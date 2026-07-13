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
  // Extrude buildings to 3D
  const layers = map.getStyle().layers;
  let labelLayerId;
  for (let i = 0; i < layers.length; i++) {
    if (layers[i].type === 'symbol' && layers[i].layout['text-field']) {
      labelLayerId = layers[i].id;
      break;
    }
  }

  try {
    map.addLayer({
      'id': '3d-buildings',
      'source': 'carto',
      'source-layer': 'building',
      'type': 'fill-extrusion',
      'minzoom': 14,
      'paint': {
        'fill-extrusion-color': '#2a2a2a',
        'fill-extrusion-height': 20, // Force buildings to be 20m tall
        'fill-extrusion-base': 0,
        'fill-extrusion-opacity': 0.8
      }
    }, labelLayerId);
  } catch(e) { console.error('Failed to extrude buildings', e); }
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
        const nameParts = item.display_name.split(',');
        const shortName = nameParts.slice(0, 2).join(',');
        
        div.innerHTML = `<span class="result-item-name">${shortName}</span> <span class="result-type">${item.type || 'place'}</span>`;
        div.addEventListener('click', () => {
          searchInput.value = nameParts[0];
          searchResults.classList.remove('visible');
          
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
  }, 400);
});

document.getElementById('locate-btn').addEventListener('click', () => {
  const query = searchInput.value;
  if (query) executeSearch(query);
});


// --- GPS Geolocation ---
const geolocate = new maplibregl.GeolocateControl({
  positionOptions: { enableHighAccuracy: true },
  trackUserLocation: true,
  showUserHeading: true
});
map.addControl(geolocate); // Native control added but hidden via CSS
document.getElementById('gps-btn').addEventListener('click', () => {
  geolocate.trigger();
});

// --- Routing System (OSRM) ---
let waypoints = [];
let routeMarkers = [];

const navPanel = document.getElementById('nav-panel');
const navSteps = document.getElementById('nav-steps');

function formatDistance(meters) {
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

// Map maneuvers to icons
function getManeuverIcon(type, modifier) {
  if (type === 'depart') return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="3"/></svg>`;
  if (type === 'arrive') return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/></svg>`;
  
  if (modifier && modifier.includes('left')) return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>`;
  if (modifier && modifier.includes('right')) return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="15 14 20 9 15 4"/><path d="M4 20v-7a4 4 0 0 1 4-4h12"/></svg>`;
  
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg>`;
}

map.on('contextmenu', async (e) => {
  const coords = e.lngLat;
  
  // Reset if we already have 2 points
  if (waypoints.length >= 2) {
    waypoints = [];
    routeMarkers.forEach(m => m.remove());
    routeMarkers = [];
    navPanel.classList.add('hidden');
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
  // Using public OSRM with steps=true
  const url = `https://router.project-osrm.org/route/v1/driving/${start[0]},${start[1]};${end[0]},${end[1]}?overview=full&geometries=geojson&steps=true`;
  
  try {
    const res = await fetch(url);
    const data = await res.json();
    
    if (data.routes && data.routes.length > 0) {
      const route = data.routes[0];
      const routeGeoJSON = route.geometry;
      
      // Render Route Line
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
          'layout': { 'line-join': 'round', 'line-cap': 'round' },
          'paint': { 'line-color': '#a78bfa', 'line-width': 5, 'line-opacity': 0.8 }
        });
      }
      
      // Populate Turn-by-Turn Panel
      navSteps.innerHTML = '';
      if (route.legs && route.legs[0] && route.legs[0].steps) {
        route.legs[0].steps.forEach(step => {
          const maneuver = step.maneuver;
          const instruction = maneuver.instruction || `${maneuver.type} ${maneuver.modifier || ''}`;
          const distance = formatDistance(step.distance);
          
          const div = document.createElement('div');
          div.className = 'nav-step';
          div.innerHTML = `
            <div class="step-icon">${getManeuverIcon(maneuver.type, maneuver.modifier)}</div>
            <div>
              <div class="step-instruction">${instruction}</div>
              <div class="step-distance">${distance}</div>
            </div>
          `;
          navSteps.appendChild(div);
        });
        navPanel.classList.remove('hidden');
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

// Hide dropdown when clicking outside
document.addEventListener('click', (e) => {
  if (!e.target.closest('.search-box')) {
    searchResults.classList.remove('visible');
  }
});

// --- Autocomplete ---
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
