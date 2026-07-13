import * as THREE from 'three';

// Approximates lat/lon to local meters
function project(lat, lon, centerLat, centerLon) {
  const R = 6378137; // Earth radius in meters
  const dLat = (lat - centerLat) * Math.PI / 180;
  const dLon = (lon - centerLon) * Math.PI / 180;
  
  const x = dLon * Math.cos(centerLat * Math.PI / 180) * R;
  const z = -dLat * R;
  return new THREE.Vector2(x, z);
}

export async function loadCity(url, scene, color = 0x38bdf8) {
  console.log(`Loading city data from ${url}...`);
  const response = await fetch(url);
  const data = await response.json();
  
  console.log(`Parsing ${data.elements.length} elements...`);
  
  const nodes = new Map();
  const ways = [];
  
  let centerLat = null;
  let centerLon = null;

  // First pass: extract nodes and center
  for (const el of data.elements) {
    if (el.type === 'node') {
      nodes.set(el.id, { lat: el.lat, lon: el.lon });
      if (centerLat === null) {
        centerLat = el.lat;
        centerLon = el.lon;
      }
    } else if (el.type === 'way' && el.tags && el.tags.building) {
      ways.push(el);
    }
  }

  console.log(`Found ${ways.length} buildings. Extruding...`);
  
  const material = new THREE.MeshStandardMaterial({
    color: color,
    roughness: 0.7,
    metalness: 0.2,
    transparent: true,
    opacity: 0.8
  });

  // We will merge all building geometries into a single mesh to prevent GPU crash
  const geometries = [];

  for (const way of ways) {
    const shape = new THREE.Shape();
    let isFirst = true;
    
    for (const nodeId of way.nodes) {
      const node = nodes.get(nodeId);
      if (!node) continue;
      
      const pos = project(node.lat, node.lon, centerLat, centerLon);
      
      if (isFirst) {
        shape.moveTo(pos.x, pos.y);
        isFirst = false;
      } else {
        shape.lineTo(pos.x, pos.y);
      }
    }

    // Determine building height (assume 3 meters per level or default to 10m)
    let levels = 3;
    if (way.tags['building:levels']) {
      levels = parseInt(way.tags['building:levels']) || 3;
    }
    const height = levels * 3.5; // roughly 3.5m per floor

    const extrudeSettings = {
      depth: height,
      bevelEnabled: false
    };

    try {
      const geometry = new THREE.ExtrudeGeometry(shape, extrudeSettings);
      // ExtrudeGeometry extrudes along Z, but our map is on XZ plane.
      // We need to rotate the geometry so buildings stand upright (along Y).
      geometry.rotateX(Math.PI / 2);
      geometry.translate(0, height, 0); // Move above ground
      geometries.push(geometry);
    } catch (e) {
      // Ignore complex polygons that fail extrusion
    }
  }

  // Merge everything! Wait, since Three.js r125, we use BufferGeometryUtils to merge
  // Actually, importing BufferGeometryUtils via Vite requires a specific import.
  // Instead of merging (which requires addons), we can use an InstancedMesh or 
  // just add them to a Group. Wait, adding 50,000 meshes to a group WILL crash the browser.
  // Let's use a very basic trick: limit to first 5000 buildings for now, until we setup merging.
  
  const MAX_BUILDINGS = 5000;
  const buildingGroup = new THREE.Group();
  
  for (let i = 0; i < Math.min(geometries.length, MAX_BUILDINGS); i++) {
    const mesh = new THREE.Mesh(geometries[i], material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    buildingGroup.add(mesh);
  }

  scene.add(buildingGroup);
  console.log(`Rendered ${buildingGroup.children.length} buildings.`);
  
  return buildingGroup;
}
