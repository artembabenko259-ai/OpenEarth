import maplibregl from 'maplibre-gl';

const map = new maplibregl.Map({
  container: 'map',
  // A sleek, minimal dark vector map style (Carto Dark Matter)
  style: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
  center: [36.2304, 49.9935], // Kharkiv
  zoom: 13,
  pitch: 0,
  bearing: 0,
  antialias: true
});

map.on('load', () => {
  // Add 3D building extrusion if building data exists in the tiles
  // Note: Carto Dark Matter vector tiles have a 'building' layer, we can extrude it.
  const layers = map.getStyle().layers;
  let labelLayerId;
  for (let i = 0; i < layers.length; i++) {
    if (layers[i].type === 'symbol' && layers[i].layout['text-field']) {
      labelLayerId = layers[i].id;
      break;
    }
  }

  // Attempt to extrude buildings (depends on the vector tile source features)
  try {
    map.addLayer({
      'id': '3d-buildings',
      'source': 'carto', // The source name in Dark Matter style
      'source-layer': 'building',
      'type': 'fill-extrusion',
      'minzoom': 14,
      'paint': {
        'fill-extrusion-color': '#1f1f1f',
        'fill-extrusion-height': 15, // Fixed height since Carto might not have 'height' properties
        'fill-extrusion-base': 0,
        'fill-extrusion-opacity': 0.8
      }
    }, labelLayerId);
  } catch(e) {}
});

// UI Interactivity
document.getElementById('btn-2d').addEventListener('click', (e) => {
  document.getElementById('btn-3d').classList.remove('active');
  e.target.classList.add('active');
  map.easeTo({ pitch: 0, bearing: 0, duration: 1000 });
});

document.getElementById('btn-3d').addEventListener('click', (e) => {
  document.getElementById('btn-2d').classList.remove('active');
  e.target.classList.add('active');
  map.easeTo({ pitch: 60, bearing: -20, duration: 1000 });
});

const searchInput = document.getElementById('search-input');
const searchResults = document.getElementById('search-results');
let debounceTimeout;

async function executeSearch(query) {
  if (!query) return;
  document.getElementById('locate-btn').innerHTML = '<svg class="spinner" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a9 9 0 1 1-6.219-8.56"></path></svg>';
  
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=json&limit=5`);
    const data = await res.json();
    
    searchResults.innerHTML = '';
    
    if (data && data.length > 0) {
      data.forEach(item => {
        const div = document.createElement('div');
        div.className = 'result-item';
        // Format display name nicely
        const nameParts = item.display_name.split(',');
        const shortName = nameParts.slice(0, 2).join(',');
        
        div.innerHTML = `<span class="result-item-name">${shortName}</span> <span class="result-type">${item.type || 'place'}</span>`;
        div.addEventListener('click', () => {
          searchInput.value = nameParts[0];
          searchResults.classList.remove('visible');
          
          // Cinematic flight path
          map.flyTo({
            center: [parseFloat(item.lon), parseFloat(item.lat)],
            zoom: 14,
            speed: 0.8,
            curve: 1.5,
            easing: (t) => t * (2 - t)
          });
        });
        searchResults.appendChild(div);
      });
      searchResults.classList.add('visible');
    } else {
      searchResults.classList.remove('visible');
    }
  } catch (e) {
    console.error("Geocoding failed", e);
  }
  
  document.getElementById('locate-btn').innerHTML = '<kbd>↵</kbd>';
}

searchInput.addEventListener('input', (e) => {
  clearTimeout(debounceTimeout);
  const val = e.target.value.trim();
  if (val.length < 2) {
    searchResults.classList.remove('visible');
    return;
  }
  debounceTimeout = setTimeout(() => {
    executeSearch(val);
  }, 400); // 400ms debounce
});

document.getElementById('locate-btn').addEventListener('click', () => {
  const query = searchInput.value;
  if (query) executeSearch(query);
});

// Hide dropdown when clicking outside
document.addEventListener('click', (e) => {
  if (!e.target.closest('.search-box')) {
    searchResults.classList.remove('visible');
  }
});

// --- Routing System (OSRM) ---
let waypoints = [];
let routeMarkers = [];

map.on('contextmenu', async (e) => {
  const coords = e.lngLat;
  
  // Reset if we already have 2 points
  if (waypoints.length >= 2) {
    waypoints = [];
    routeMarkers.forEach(m => m.remove());
    routeMarkers = [];
    if (map.getSource('route')) {
      map.removeLayer('route-line');
      map.removeSource('route');
    }
  }

  waypoints.push([coords.lng, coords.lat]);
  
  // Add a sleek marker
  const el = document.createElement('div');
  el.style.width = '12px';
  el.style.height = '12px';
  el.style.background = waypoints.length === 1 ? '#38bdf8' : '#f43f5e'; // Blue for A, Red for B
  el.style.borderRadius = '50%';
  el.style.border = '2px solid #fff';
  el.style.boxShadow = '0 0 10px rgba(0,0,0,0.5)';
  
  const marker = new maplibregl.Marker(el)
    .setLngLat(coords)
    .addTo(map);
    
  routeMarkers.push(marker);

  // If we have both points, calculate route!
  if (waypoints.length === 2) {
    calculateRoute(waypoints[0], waypoints[1]);
  }
});

async function calculateRoute(start, end) {
  // Using public OSRM (Open Source Routing Machine) API
  const url = `https://router.project-osrm.org/route/v1/driving/${start[0]},${start[1]};${end[0]},${end[1]}?overview=full&geometries=geojson`;
  
  try {
    const res = await fetch(url);
    const data = await res.json();
    
    if (data.routes && data.routes.length > 0) {
      const routeGeoJSON = data.routes[0].geometry;
      
      // Draw the route on the map
      if (map.getSource('route')) {
        map.getSource('route').setData(routeGeoJSON);
      } else {
        map.addSource('route', {
          'type': 'geojson',
          'data': routeGeoJSON
        });
        map.addLayer({
          'id': 'route-line',
          'type': 'line',
          'source': 'route',
          'layout': {
            'line-join': 'round',
            'line-cap': 'round'
          },
          'paint': {
            'line-color': '#a78bfa', // Taste-skill elegant purple
            'line-width': 5,
            'line-opacity': 0.8
          }
        });
      }
      
      // Animate camera to fit the route
      const coordinates = routeGeoJSON.coordinates;
      const bounds = coordinates.reduce((bounds, coord) => {
        return bounds.extend(coord);
      }, new maplibregl.LngLatBounds(coordinates[0], coordinates[0]));
      
      map.fitBounds(bounds, {
        padding: 60,
        speed: 1.2,
        curve: 1.5,
        easing: (t) => t * (2 - t)
      });
    }
  } catch(e) {
    console.error("Routing failed:", e);
  }
}

// --- Hotkeys ---
document.addEventListener('keydown', (e) => {
  if (document.activeElement.tagName === 'INPUT') {
    if (e.key === 'Enter') {
      document.getElementById('locate-btn').click();
    }
    return;
  }

  
  if (e.key.toLowerCase() === 'm') {
    document.getElementById('btn-2d').click();
  }
  if (e.key === '3') {
    document.getElementById('btn-3d').click();
  }
});
