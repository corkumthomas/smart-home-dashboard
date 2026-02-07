const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const axios = require('axios');
const fs = require('fs');
const { Client } = require('tplink-smarthome-api');
const cheerio = require('cheerio');
const { exec } = require('child_process');
const path = require('path');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const PORT = 8080;
const HAP_PORTS = [51826, 53365];
const CONFIG_FILE = '/home/invertercompany/smart-home-dashboard/location-config.json';

// Initialize TP-Link client
const tplinkClient = new Client();
const deviceMap = new Map(); // Maps various name variations to device

app.use(express.static('public'));
app.use(express.json());

const TYPE_MAP = { '43': 'Lightbulb', '49': 'Switch', '47': 'Outlet' };
const CHAR_MAP = { '25': 'On', '08': 'Brightness', '13': 'Hue', '2F': 'Saturation', 'CE': 'ColorTemperature', '23': 'Name' };

async function getHAPAccessories() {
  const all = [];
  for (const port of HAP_PORTS) {
    try {
      const r = await axios.get('http://localhost:' + port + '/accessories');
      all.push(...(r.data.accessories || []));
    } catch (e) {}
  }
  return all;
}

async function getDeviceStates() {
  const accessories = await getHAPAccessories();
  const devices = [];
  
  accessories.forEach(acc => {
    if (!acc.services) return;
    let info = {};
    const infoSvc = acc.services.find(s => s.type === '3E');
    if (infoSvc) {
      infoSvc.characteristics.forEach(c => {
        if (c.type === '20') info.Manufacturer = c.value;
        if (c.type === '21') info.Model = c.value;
        if (c.type === '23') info.Name = c.value;
      });
    }
    
    acc.services.forEach(svc => {
      if (!TYPE_MAP[svc.type]) return;
      const values = {};
      let name = '';
      
      svc.characteristics.forEach(c => {
        const ct = CHAR_MAP[c.type];
        if (ct && c.value !== undefined) {
          if (ct === 'Name') name = c.value;
          else values[ct] = c.value;
        }
      });
      
      devices.push({
        uniqueId: acc.aid + '-' + svc.iid,
        aid: acc.aid,
        iid: svc.iid,
        serviceName: name || info.Name || 'Unknown',
        type: TYPE_MAP[svc.type] === 'Lightbulb' ? 'bulb' : 'plug',
        supportsColor: values.Hue !== undefined,
        values: values,
        accessoryInformation: { Manufacturer: info.Manufacturer || 'Unknown', Model: info.Model || 'Unknown' }
      });
    });
  });
  
  return devices;
}

// Discover and map TP-Link devices
async function discoverDevices() {
  try {
    tplinkClient.startDiscovery({ deviceTypes: ['plug', 'bulb'] });
    tplinkClient.on('device-new', (device) => {
      const alias = (device.alias || device.name || '').toLowerCase().trim();
      
      // Store multiple name variations for matching
      deviceMap.set(alias, device);
      
      // Also try partial matches (e.g., "bathroom light" -> "bathroom")
      const firstWord = alias.split(' ')[0];
      if (firstWord && !deviceMap.has(firstWord)) {
        deviceMap.set(firstWord, device);
      }
      
      console.log(`Discovered: ${device.alias} at ${device.host}`);
    });
  } catch (e) {
    console.error('Discovery error:', e.message);
  }
}

// Find device by trying various name matches
function findDevice(serviceName) {
  const searchName = serviceName.toLowerCase().trim();
  
  // Try exact match first
  if (deviceMap.has(searchName)) {
    return deviceMap.get(searchName);
  }
  
  // Try partial match (first word)
  const firstWord = searchName.split(' ')[0];
  if (deviceMap.has(firstWord)) {
    return deviceMap.get(firstWord);
  }
  
  // Try finding device where alias contains the search name
  for (const [key, device] of deviceMap.entries()) {
    if (key.includes(searchName) || searchName.includes(key)) {
      return device;
    }
  }
  
  return null;
}

// Control device directly
async function controlDeviceDirectly(serviceName, characteristicType, value) {
  const device = findDevice(serviceName);
  
  if (!device) {
    console.error(`Device not found: ${serviceName}`);
    console.log('Available devices:', Array.from(deviceMap.keys()));
    return false;
  }
  
  try {
    if (characteristicType === 'On') {
      await device.setPowerState(value);
      console.log(`Set ${serviceName} (${device.alias}) power to ${value}`);
      return true;
    } else if (characteristicType === 'Brightness' && device.supportsBrightness) {
      await device.lighting.setLightState({ brightness: value });
      console.log(`Set ${serviceName} brightness to ${value}`);
      return true;
    } else if (characteristicType === 'Color' && device.supportsColor) {
      await device.lighting.setLightState({ 
        hue: value.hue, 
        saturation: value.saturation 
      });
      console.log(`Set ${serviceName} color to H:${value.hue} S:${value.saturation}`);
      return true;
    }
    return false;
  } catch (e) {
    console.error(`Control error for ${serviceName}:`, e.message);
    return false;
  }
}

function getLocationConfig() {
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
    }
  } catch (e) {}
  return { lat: 49.4928, lon: -117.2948, location: 'Nelson, BC' };
}

function saveLocationConfig(config) {
  try {
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2));
  } catch (e) {
    console.error('Failed to save location config:', e.message);
  }
}

function mapWeatherCode(code) {
  const codes = { 
    0: 'clear', 1: 'clear', 2: 'clouds', 3: 'clouds', 
    45: 'fog', 48: 'fog', 
    51: 'drizzle', 53: 'drizzle', 55: 'drizzle', 
    61: 'rain', 63: 'rain', 65: 'rain', 
    71: 'snow', 73: 'snow', 75: 'snow', 77: 'snow',
    80: 'rain', 81: 'rain', 82: 'rain', 85: 'snow', 86: 'snow',
    95: 'thunderstorm', 96: 'thunderstorm', 99: 'thunderstorm' 
  };
  return codes[code] || 'clouds';
}

function getWeatherDescription(code) {
  const descs = { 
    0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Overcast', 
    45: 'Foggy', 48: 'Foggy', 
    51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 
    61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 
    71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains',
    80: 'Rain showers', 81: 'Rain showers', 82: 'Heavy showers', 
    85: 'Snow showers', 86: 'Heavy snow showers',
    95: 'Thunderstorm', 96: 'Thunderstorm with hail', 99: 'Thunderstorm with hail' 
  };
  return descs[code] || 'Cloudy';
}

app.get('/api/devices', async (req, res) => res.json(await getDeviceStates()));

app.post('/api/device/:uniqueId/control', async (req, res) => {
  const [aid, svcIid] = req.params.uniqueId.split('-').map(Number);
  const devices = await getDeviceStates();
  const device = devices.find(d => d.aid === aid && d.iid === svcIid);
  
  if (!device) {
    return res.json({ success: false, error: 'Device not found' });
  }
  
  const success = await controlDeviceDirectly(
    device.serviceName, 
    req.body.characteristicType, 
    req.body.value
  );
  
  res.json({ success });
});

// Camera configuration
let cameraConfig = null;
try {
  cameraConfig = JSON.parse(fs.readFileSync('./camera-config.json', 'utf8'));
  console.log('📷 Camera config loaded:', cameraConfig.host);
} catch (e) {
  console.log('No camera config found - create camera-config.json to enable');
}

// Get camera snapshot
app.get('/api/camera/snapshot', async (req, res) => {
  if (!cameraConfig) {
    return res.json({ success: false, message: 'Camera not configured' });
  }

  const rtspUrl = `rtsp://${cameraConfig.username}:${cameraConfig.password}@${cameraConfig.host}:${cameraConfig.rtspPort}${cameraConfig.streamPath}`;
  const outputPath = path.join(__dirname, 'public', 'camera-snapshot.jpg');

  exec(`ffmpeg -rtsp_transport tcp -i "${rtspUrl}" -frames:v 1 -y -update 1 "${outputPath}" 2>&1`, (error, stdout, stderr) => {
    if (error) {
      console.error('Camera snapshot error:', stderr.substring(0, 500));
      return res.json({
        success: false,
        message: 'Enable RTSP in Tapo app: Settings > Advanced > Camera Account',
        error: 'Connection failed - RTSP may not be enabled'
      });
    }
    res.json({ success: true, snapshot: '/camera-snapshot.jpg?t=' + Date.now() });
  });
});

// Get RTSP stream URL
app.get('/api/camera/stream-url', (req, res) => {
  if (!cameraConfig) {
    return res.json({ success: false, message: 'Camera not configured' });
  }

  res.json({
    success: true,
    streamUrl: `/camera/stream`,
    snapshotUrl: '/api/camera/snapshot',
    rtspUrl: `rtsp://${cameraConfig.username}:***@${cameraConfig.host}:${cameraConfig.rtspPort}${cameraConfig.streamPath}`
  });
});

// Camera status check
app.get('/api/camera/status', (req, res) => {
  if (!cameraConfig) {
    return res.json({ online: false, message: 'Not configured' });
  }

  exec(`ping -c 1 -W 2 ${cameraConfig.host}`, (error) => {
    res.json({
      online: !error,
      host: cameraConfig.host,
      message: error ? 'Camera offline' : 'Camera reachable - Enable RTSP in Tapo app if stream fails'
    });
  });
});

app.get('/api/location', (req, res) => {
  res.json(getLocationConfig());
});

app.post('/api/location', (req, res) => {
  const { lat, lon, location } = req.body;
  if (lat && lon && location) {
    saveLocationConfig({ lat, lon, location });
    res.json({ success: true });
  } else {
    res.json({ success: false, error: 'Missing parameters' });
  }
});

app.post('/api/weather', async (req, res) => {
  try {
    const config = getLocationConfig();
    const latitude = config.lat;
    const longitude = config.lon;
    const location = config.location;
    
    const swobUrl = `https://api.weather.gc.ca/collections/swob-realtime/items?lang=en&limit=1&bbox=${longitude-0.2},${latitude-0.2},${longitude+0.2},${latitude+0.2}&sortby=-date_tm-value&f=json`;
    
    let currentTemp = null;
    let stationName = location;
    
    try {
      const swobResponse = await axios.get(swobUrl, { timeout: 5000 });
      if (swobResponse.data.features && swobResponse.data.features.length > 0) {
        const station = swobResponse.data.features[0];
        currentTemp = station.properties['air_temp'];
        stationName = station.properties['stn_nam-value'] || location;
      }
    } catch (e) {
      console.error('Environment Canada API error:', e.message);
    }
    
    const meteoUrl = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,weather_code&hourly=temperature_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset&temperature_unit=celsius&timezone=auto&forecast_days=5&forecast_hours=24`;
    const meteoResponse = await axios.get(meteoUrl);
    const d = meteoResponse.data;
    
    const temperature = currentTemp !== null ? currentTemp : d.current.temperature_2m;
    const tempSource = currentTemp !== null ? 'Environment Canada' : 'Open-Meteo';
    
    const sunrise = new Date(d.daily.sunrise[0]);
    const sunset = new Date(d.daily.sunset[0]);
    const dawnStart = new Date(sunrise.getTime() - 30 * 60000);
    const duskEnd = new Date(sunset.getTime() + 30 * 60000);
    
    // Get next 12 hours of hourly forecast
    const hourly = [];
    const now = new Date();
    for (let i = 0; i < Math.min(12, d.hourly.time.length); i++) {
      const hourTime = new Date(d.hourly.time[i]);
      if (hourTime > now) {
        hourly.push({
          time: hourTime.toLocaleTimeString('en-US', { hour: 'numeric' }),
          temp: Math.round(d.hourly.temperature_2m[i]),
          condition: mapWeatherCode(d.hourly.weather_code[i])
        });
      }
      if (hourly.length >= 12) break;
    }

    res.json({
      location: stationName,
      tempSource: tempSource,
      current: {
        temp: temperature,
        condition: mapWeatherCode(d.current.weather_code),
        description: getWeatherDescription(d.current.weather_code)
      },
      sun: {
        sunrise: sunrise.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
        sunset: sunset.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
        dawnStart: dawnStart.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
        duskEnd: duskEnd.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
      },
      hourly: hourly,
      forecast: d.daily.time.map((date, i) => ({
        date: new Date(date).toLocaleDateString('en-US', { weekday: 'short' }),
        high: d.daily.temperature_2m_max[i],
        low: d.daily.temperature_2m_min[i],
        condition: mapWeatherCode(d.daily.weather_code[i])
      }))
    });
  } catch (e) {
    console.error('Weather error:', e.message);
    res.json({ error: 'Weather unavailable' });
  }
});

app.get('/api/news', async (req, res) => {
  try {
    const r = await axios.get('https://hacker-news.firebaseio.com/v0/topstories.json');
    const articles = [];
    for (const id of r.data.slice(0, 8)) {
      try {
        const story = await axios.get(`https://hacker-news.firebaseio.com/v0/item/${id}.json`);
        articles.push({
          title: story.data.title,
          source: 'Hacker News',
          time: new Date(story.data.time * 1000).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
          url: story.data.url || `https://news.ycombinator.com/item?id=${id}`
        });
      } catch (e) {}
    }
    res.json({ articles });
  } catch (e) {
    res.json({ articles: [] });
  }
});

wss.on('connection', ws => {
  getDeviceStates().then(d => ws.send(JSON.stringify({ type: 'devices', data: d })));
});

setInterval(async () => {
  const d = await getDeviceStates();
  wss.clients.forEach(c => c.readyState === WebSocket.OPEN && c.send(JSON.stringify({ type: 'devices', data: d })));
}, 3000);


// ===== CAMERA SERVICE =====
app.get('/api/news/article', async (req, res) => {
  try {
    const url = req.query.url;
    if (!url) return res.json({ error: 'URL required' });
    const response = await axios.get(url, { timeout: 10000 });
    const dollar = cheerio.load(response.data);
    dollar('script, style, nav, header, footer').remove();
    let content = dollar('article').text() || dollar('main').text() || dollar('body').text();
    content = content.replace(/\s+/g, ' ').trim().substring(0, 5000);
    const title = dollar('title').text() || dollar('h1').first().text();
    res.json({ title: title.trim(), content: content, url: url });
  } catch (e) {
    res.json({ error: 'Failed to fetch article', message: e.message });
  }
});

// ===== STOCKS =====
const YahooFinance = require('yahoo-finance2').default;
const yahooFinance = new YahooFinance();

app.get('/api/stocks/quote', async (req, res) => {
  try {
    const symbol = req.query.symbol || 'AAPL';
    const quote = await yahooFinance.quote(symbol);
    res.json({
      symbol: quote.symbol,
      name: quote.shortName || quote.longName,
      price: quote.regularMarketPrice,
      change: quote.regularMarketChange,
      changePercent: quote.regularMarketChangePercent
    });
  } catch (e) {
    res.json({ error: e.message });
  }
});

app.get('/api/stocks/portfolio', async (req, res) => {
  try {
    const portfolioPath = '/home/invertercompany/smart-home-dashboard/portfolio.json';
    let portfolio = { stocks: ['AAPL', 'GOOGL', 'MSFT', 'TSLA'] };
    if (fs.existsSync(portfolioPath)) {
      portfolio = JSON.parse(fs.readFileSync(portfolioPath, 'utf8'));
    } else {
      fs.writeFileSync(portfolioPath, JSON.stringify(portfolio, null, 2));
    }
    const quotes = await Promise.all(
      portfolio.stocks.map(async (symbol) => {
        try {
          const quote = await yahooFinance.quote(symbol);
          return {
            symbol: quote.symbol,
            name: quote.shortName,
            price: quote.regularMarketPrice,
            change: quote.regularMarketChange,
            changePercent: quote.regularMarketChangePercent
          };
        } catch (e) {
          return { symbol, error: e.message };
        }
      })
    );
    res.json({ portfolio: quotes });
  } catch (e) {
    res.json({ error: e.message });
  }
});

app.post('/api/stocks/portfolio', (req, res) => {
  const portfolioPath = '/home/invertercompany/smart-home-dashboard/portfolio.json';
  const portfolio = { stocks: req.body.stocks || [] };
  fs.writeFileSync(portfolioPath, JSON.stringify(portfolio, null, 2));
  res.json({ success: true });
});

console.log('Camera AI, news reader, and stocks enabled');



server.listen(PORT, '0.0.0.0', () => {
  console.log('Dashboard on http://0.0.0.0:' + PORT);
  console.log('Location:', getLocationConfig().location);
  console.log('Weather: Environment Canada + Open-Meteo');
  console.log('Discovering TP-Link devices...');
  discoverDevices();
  getDeviceStates().then(d => console.log('Found', d.length, 'devices'));
});

// ===== REMOTE SLEEP CONTROL =====
let displaySleepState = { sleeping: false, timestamp: null };

app.get('/api/display/sleep', (req, res) => {
  displaySleepState.sleeping = true;
  displaySleepState.timestamp = new Date().toISOString();
  res.json({ success: true, state: 'sleeping' });
});

app.get('/api/display/wake', (req, res) => {
  displaySleepState.sleeping = false;
  displaySleepState.timestamp = new Date().toISOString();
  res.json({ success: true, state: 'awake' });
});

app.get('/api/display/status', (req, res) => {
  res.json(displaySleepState);
});

console.log('✅ Remote display sleep control enabled');
