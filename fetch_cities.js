import fs from 'fs';

const OVERPASS_API = 'https://overpass-api.de/api/interpreter';

async function fetchCity(name, filename) {
  console.log(`[+] Fetching building data for ${name}... (This might take a while, it's a huge city!)`);
  
  // Overpass QL query: Find the city by name, then get all buildings inside it
  const query = `
    [out:json][timeout:900][maxsize:1073741824];
    area["name:uk"="${name}"]->.searchArea;
    (
      way["building"](area.searchArea);
    );
    out body;
    >;
    out skel qt;
  `;

  try {
    const response = await fetch(OVERPASS_API, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Accept': '*/*',
        'User-Agent': 'OpenEarth/1.0 (Custom 3D Renderer)'
      },
      body: 'data=' + encodeURIComponent(query)
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`HTTP error! status: ${response.status}, message: ${errorText}`);
    }

    const data = await response.text();
    const sizeMB = (Buffer.byteLength(data, 'utf8') / (1024 * 1024)).toFixed(2);
    
    fs.writeFileSync(`./public/${filename}`, data);
    console.log(`[+] Successfully saved ${name} to ${filename} (${sizeMB} MB)`);
    
  } catch (error) {
    console.error(`[-] Failed to fetch ${name}:`, error);
  }
}

async function main() {
  if (!fs.existsSync('./public')) {
    fs.mkdirSync('./public');
  }

  // Fetching both cities sequentially to avoid overloading the Overpass server
  await fetchCity('Харків', 'kharkiv.json');
  await fetchCity('Кривий Ріг', 'kryvyi_rih.json');
  
  console.log('All offline data downloaded successfully! We are ready to extrude 3D.');
}

main();
