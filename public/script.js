// Global weather data for sleep screen
let weatherData = null;

// Clock update
function updateClock() {
    const now = new Date();
    const timeStr = now.toLocaleTimeString('en-US', { 
        hour: 'numeric', 
        minute: '2-digit',
        hour12: true 
    });
    document.getElementById('clock').textContent = timeStr;
    
    // Also update sleep screen time if sleeping
    if (isSleeping) {
        document.getElementById('sleep-time').textContent = timeStr;
    }
}

// Sleep mode with weather display
let isSleeping = false;
function toggleSleep() {
    if (isSleeping) {
        window.location.reload();
    } else {
        isSleeping = true;
        document.getElementById('main-container').style.display = 'none';
        document.getElementById('sleep-btn').style.display = 'none';
        document.getElementById('clock').style.display = 'none';
        document.getElementById('wake-overlay').style.display = 'flex';
        
        // Update sleep screen with current time and weather
        updateClock();
        updateSleepWeather();
    }
}

function updateSleepWeather() {
    if (!weatherData) return;
    
    const icons = { clear: '☀️', clouds: '☁️', rain: '🌧️', drizzle: '🌦️', snow: '❄️', thunderstorm: '⛈️', fog: '🌫️' };
    const icon = icons[weatherData.current.condition] || '🌤️';
    
    document.getElementById('sleep-temp').textContent = icon + ' ' + Math.round(weatherData.current.temp) + '°C';
    document.getElementById('sleep-condition').textContent = weatherData.current.description;
    
    if (weatherData.sun) {
        document.getElementById('sleep-sun-times').innerHTML = 
            '<div class="sleep-sun-time"><div class="sleep-sun-label">Sunrise</div><div class="sleep-sun-value">' + weatherData.sun.sunrise + '</div></div>' +
            '<div class="sleep-sun-time"><div class="sleep-sun-label">Sunset</div><div class="sleep-sun-value">' + weatherData.sun.sunset + '</div></div>';
    }
}

// Tab switching
document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        const tabName = btn.dataset.tab;
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
        document.getElementById(tabName + '-tab').classList.add('active');
        
        if (tabName === 'weather') loadWeather();
        if (tabName === 'news') loadNews();
    });
});

// Devices
let ws, devices = [];
let expandedDevice = null;

function initWebSocket() {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(protocol + '//' + window.location.host);
    
    ws.onopen = () => console.log('Connected');
    ws.onmessage = (e) => {
        const msg = JSON.parse(e.data);
        if (msg.type === 'devices') {
            devices = msg.data;
            renderDevices();
        }
    };
    ws.onerror = (e) => console.error('WS error:', e);
    ws.onclose = () => setTimeout(initWebSocket, 3000);
}

function renderDevices() {
    const grid = document.getElementById('devices-grid');
    if (!devices.length) {
        grid.innerHTML = '<div class="loading"><div class="loading-spinner"></div>Loading...</div>';
        return;
    }
    
    grid.innerHTML = devices.map(d => {
        const on = d.values?.On || false;
        const bright = d.values?.Brightness || 100;
        const hue = d.values?.Hue || 0;
        const sat = d.values?.Saturation || 0;
        const color = d.supportsColor;
        const exp = expandedDevice === d.uniqueId;
        
        const icon = d.type === 'bulb' ? '💡' : '🔌';
        
        let html = '<div class="device-card-compact ' + (on ? 'on' : '') + (exp ? ' expanded' : '') + '" data-id="' + d.uniqueId + '">';
        html += '<div class="device-header-compact" onclick="toggleExpand(event, \'' + d.uniqueId + '\')">'; 
        html += '<div class="device-icon-compact">' + icon + '</div>';
        html += '<div class="device-toggle-compact" onclick="event.stopPropagation(); toggleDevice(\'' + d.uniqueId + '\', ' + !on + ')"></div>';
        html += '</div>';
        html += '<div class="device-name-compact" onclick="toggleExpand(event, \'' + d.uniqueId + '\')">' + d.serviceName + '</div>';
        html += '<div class="device-type-compact" onclick="toggleExpand(event, \'' + d.uniqueId + '\')">' + (d.accessoryInformation?.Model || '') + '</div>';
        
        if (d.type === 'bulb' && exp) {
            html += '<div class="device-controls-expanded">';
            html += '<div class="brightness-label"><span>Brightness</span><span>' + bright + '%</span></div>';
            html += '<input type="range" class="brightness-slider" min="0" max="100" value="' + bright + '" onchange="setBrightness(\'' + d.uniqueId + '\', this.value)" onclick="event.stopPropagation()" ' + (on ? '' : 'disabled') + '>';
            
            if (color) {
                html += '<div class="color-label"><span>Color</span></div>';
                html += '<input type="range" class="hue-slider" min="0" max="360" value="' + hue + '" oninput="setColor(\'' + d.uniqueId + '\', this.value, ' + sat + ')" onclick="event.stopPropagation()" ' + (on ? '' : 'disabled') + '>';
            }
            html += '</div>';
        }
        
        html += '</div>';
        return html;
    }).join('');
}

function toggleExpand(event, id) {
    event.stopPropagation();
    expandedDevice = expandedDevice === id ? null : id;
    renderDevices();
}

async function toggleDevice(id, val) {
    try {
        const response = await fetch('/api/device/' + id + '/control', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ characteristicType: 'On', value: val })
        });
        const result = await response.json();
        console.log('Toggle result:', result);
        
        // Update local state immediately for UI feedback
        const device = devices.find(d => d.uniqueId === id);
        if (device) {
            device.values.On = val ? 1 : 0;
            renderDevices();
        }
    } catch (e) {
        console.error('Toggle error:', e);
    }
}

async function setBrightness(id, val) {
    try {
        await fetch('/api/device/' + id + '/control', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ characteristicType: 'Brightness', value: parseInt(val) })
        });
    } catch (e) {}
}

async function setColor(id, hue, sat) {
    try {
        await fetch('/api/device/' + id + '/control', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ characteristicType: 'Color', value: { hue: parseInt(hue), saturation: parseInt(sat) } })
        });
    } catch (e) {}
}

// Weather with auto-refresh every hour
let weatherInterval = null;

async function loadWeather() {
    try {
        let coords = {};
        if (navigator.geolocation) {
            try {
                const pos = await new Promise((resolve, reject) => {
                    navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 5000 });
                });
                coords = { lat: pos.coords.latitude, lon: pos.coords.longitude };
            } catch (e) {
                console.log('Geolocation denied, using saved location');
            }
        }
        
        const r = await fetch('/api/weather', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(coords)
        });
        const d = await r.json();
        
        // Store weather data globally for sleep screen
        weatherData = d;
        
        if (d.current) {
            const icons = { clear: '☀️', clouds: '☁️', rain: '🌧️', drizzle: '🌦️', snow: '❄️', thunderstorm: '⛈️', fog: '🌫️' };
            
            const now = new Date();
            const updateTime = now.toLocaleTimeString('en-US', { 
                hour: 'numeric', 
                minute: '2-digit',
                hour12: true 
            });
            
            let sunTimesHtml = '';
            if (d.sun) {
                sunTimesHtml = '<div class="sun-times">' +
                    '<div class="sun-time"><span>🌅 Dawn</span><span>' + d.sun.dawnStart + '</span></div>' +
                    '<div class="sun-time"><span>🌄 Sunrise</span><span>' + d.sun.sunrise + '</span></div>' +
                    '<div class="sun-time"><span>🌇 Sunset</span><span>' + d.sun.sunset + '</span></div>' +
                    '<div class="sun-time"><span>🌆 Dusk</span><span>' + d.sun.duskEnd + '</span></div>' +
                    '</div>';
            }
            
            const tempSourceLabel = d.tempSource ? ' (' + d.tempSource + ')' : '';
            
            document.getElementById('weather-current').innerHTML = 
                '<div><div class="weather-icon">' + (icons[d.current.condition] || '🌤️') + '</div></div>' +
                '<div style="flex: 1;"><div class="weather-temp">' + Math.round(d.current.temp) + '°C</div>' +
                '<div class="weather-desc">' + d.current.description + '</div>' +
                '<div class="weather-desc">' + d.location + tempSourceLabel + '</div>' +
                '<div class="weather-update-time">Updated at ' + updateTime + '</div></div>' +
                sunTimesHtml;
        }
        
        if (d.hourly) {
            const icons = { clear: '☀️', clouds: '☁️', rain: '🌧️', drizzle: '🌦️', snow: '❄️', thunderstorm: '⛈️', fog: '🌫️' };
            document.getElementById('weather-hourly').innerHTML =
                '<div class="hourly-title">Next 12 Hours</div>' +
                '<div class="hourly-scroll">' +
                d.hourly.map(hour =>
                    '<div class="hourly-item">' +
                    '<div class="hourly-time">' + hour.time + '</div>' +
                    '<div class="hourly-icon">' + (icons[hour.condition] || '🌤️') + '</div>' +
                    '<div class="hourly-temp">' + hour.temp + '°</div>' +
                    '</div>'
                ).join('') +
                '</div>';
        }

        if (d.forecast) {
            const icons = { clear: '☀️', clouds: '☁️', rain: '🌧️', drizzle: '🌦️', snow: '❄️', thunderstorm: '⛈️', fog: '🌫️' };
            document.getElementById('weather-forecast').innerHTML = d.forecast.map(day =>
                '<div class="forecast-day">' +
                '<div class="forecast-date">' + day.date + '</div>' +
                '<div class="forecast-icon">' + (icons[day.condition] || '🌤️') + '</div>' +
                '<div class="forecast-temp">' + Math.round(day.high) + '° / ' + Math.round(day.low) + '°</div>' +
                '</div>'
            ).join('');
        }
    } catch (e) {
        console.error('Weather error:', e);
        document.getElementById('weather-current').innerHTML = '<div class="loading">Weather unavailable</div>';
    }
}

function startWeatherAutoRefresh() {
    if (weatherInterval) {
        clearInterval(weatherInterval);
    }
    weatherInterval = setInterval(loadWeather, 3600000);
}

// News
async function loadNews() {
    try {
        const r = await fetch('/api/news');
        const d = await r.json();
        
        if (d.articles) {
            document.getElementById('news-feed').innerHTML = d.articles.map(a =>
                '<div class="news-item">' +
                '<div class="news-title">' + a.title + '</div>' +
                '<div class="news-source">' + a.source + ' • ' + a.time + '</div>' +
                '</div>'
            ).join('');
        }
    } catch (e) {
        document.getElementById('news-feed').innerHTML = '<div class="loading">News unavailable</div>';
    }
}

window.addEventListener('load', () => {
    initWebSocket();
    loadWeather();
    startWeatherAutoRefresh();
    updateClock();
    setInterval(updateClock, 1000);
});

// ===== STOCKS =====
let currentPortfolio = [];

async function loadStocks() {
    try {
        const r = await fetch('/api/stocks/portfolio');
        const d = await r.json();
        
        if (d.portfolio) {
            currentPortfolio = d.portfolio.map(s => s.symbol);
            renderStocks(d.portfolio);
        }
    } catch (e) {
        console.error('Stocks error:', e);
        document.getElementById('stocks-portfolio').innerHTML = '<div class="loading">Failed to load stocks</div>';
    }
}

function renderStocks(stocks) {
    const container = document.getElementById('stocks-portfolio');
    
    if (!stocks || stocks.length === 0) {
        container.innerHTML = '<div class="empty-state">No stocks in portfolio. Add one below!</div>';
        return;
    }
    
    container.innerHTML = stocks.map(stock => {
        if (stock.error) {
            return '<div class="stock-card"><div class="stock-symbol">' + stock.symbol + '</div><div class="stock-name">Error loading</div></div>';
        }
        
        const changeClass = stock.change >= 0 ? 'positive' : 'negative';
        const changeIcon = stock.change >= 0 ? '▲' : '▼';
        
        return '<div class="stock-card ' + changeClass + '">' +
            '<button class="stock-remove" onclick="removeStock(\'' + stock.symbol + '\')">×</button>' +
            '<div class="stock-symbol">' + stock.symbol + '</div>' +
            '<div class="stock-name">' + (stock.name || '') + '</div>' +
            '<div class="stock-price">$' + (stock.price ? stock.price.toFixed(2) : '—') + '</div>' +
            '<div class="stock-change ' + changeClass + '">' +
            changeIcon + ' $' + Math.abs(stock.change || 0).toFixed(2) + ' (' + (stock.changePercent || 0).toFixed(2) + '%)</div>' +
            '</div>';
    }).join('');
}

async function addStock() {
    const input = document.getElementById('stock-search');
    const symbol = input.value.trim().toUpperCase();
    
    if (!symbol) return;
    
    if (currentPortfolio.includes(symbol)) {
        alert('Stock already in portfolio');
        return;
    }
    
    currentPortfolio.push(symbol);
    
    try {
        await fetch('/api/stocks/portfolio', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ stocks: currentPortfolio })
        });
        
        input.value = '';
        loadStocks();
    } catch (e) {
        console.error('Add stock error:', e);
        alert('Failed to add stock');
    }
}

async function removeStock(symbol) {
    currentPortfolio = currentPortfolio.filter(s => s !== symbol);
    
    try {
        await fetch('/api/stocks/portfolio', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ stocks: currentPortfolio })
        });
        
        loadStocks();
    } catch (e) {
        console.error('Remove stock error:', e);
    }
}

// Auto-refresh stocks every 60 seconds
setInterval(() => {
    if (document.getElementById('stocks-tab').classList.contains('active')) {
        loadStocks();
    }
}, 60000);

// ===== NEWS READER =====
async function openArticle(url) {
    try {
        document.getElementById('news-feed').style.display = 'none';
        document.getElementById('news-reader').style.display = 'block';
        document.getElementById('reader-content').innerHTML = '<div class="loading"><div class="loading-spinner"></div>Loading article...</div>';
        
        const r = await fetch('/api/news/article?url=' + encodeURIComponent(url));
        const d = await r.json();
        
        if (d.error) {
            document.getElementById('reader-content').innerHTML = '<div class="reader-title">Error</div><div class="reader-text">' + d.error + '</div>';
        } else {
            document.getElementById('reader-content').innerHTML = 
                '<div class="reader-title">' + (d.title || 'Article') + '</div>' +
                '<div class="reader-url">' + url + '</div>' +
                '<div class="reader-text">' + (d.content || 'No content available') + '</div>';
        }
    } catch (e) {
        document.getElementById('reader-content').innerHTML = '<div class="reader-title">Error</div><div class="reader-text">Failed to load article</div>';
    }
}

function closeReader() {
    document.getElementById('news-reader').style.display = 'none';
    document.getElementById('news-feed').style.display = 'flex';
}

// Update news rendering to be clickable
const originalLoadNews = loadNews;
loadNews = async function() {
    try {
        const r = await fetch('/api/news');
        const d = await r.json();
        
        if (d.articles) {
            document.getElementById('news-feed').innerHTML = d.articles.map(a =>
                '<div class="news-item" onclick="openArticle(\'' + (a.url || '#') + '\')"><div class="news-title">' + a.title + '</div>' +
                '<div class="news-source">' + a.source + ' • ' + a.time + '</div></div>'
            ).join('');
        }
    } catch (e) {
        document.getElementById('news-feed').innerHTML = '<div class="loading">News unavailable</div>';
    }
};

// ===== NOTIFICATIONS =====
let notificationCount = 0;

async function loadNotifications() {
    try {
        const r = await fetch('/api/camera/notifications');
        const d = await r.json();
        
        if (d.notifications && d.notifications.length > 0) {
            notificationCount = d.notifications.length;
            updateNotificationBadge();
            renderNotifications(d.notifications);
        } else {
            notificationCount = 0;
            updateNotificationBadge();
            document.getElementById('notifications-list').innerHTML = '<div class="empty-state">No animal detections yet</div>';
        }
    } catch (e) {
        console.error('Notifications error:', e);
    }
}

function renderNotifications(notifications) {
    const container = document.getElementById('notifications-list');
    
    const animalEmojis = {
        'dog': '🐕',
        'cat': '🐈',
        'raccoon': '🦝',
        'skunk': '🦨',
        'bird': '🐦',
        'bear': '🐻'
    };
    
    container.innerHTML = notifications.map(n => {
        const emoji = animalEmojis[n.animal] || '🦝';
        const time = new Date(n.timestamp).toLocaleString();
        
        return '<div class="notification-item">' +
            '<div class="notification-icon">' + emoji + '</div>' +
            '<div class="notification-content">' +
            '<div class="notification-message">' + n.message + '</div>' +
            '<div class="notification-time">' + time + '</div>' +
            '</div>' +
            '<span class="notification-badge">' + n.confidence + '%</span>' +
            '</div>';
    }).join('');
}

function updateNotificationBadge() {
    const notifTab = document.querySelector('[data-tab="notifications"]');
    let badge = notifTab.querySelector('.notification-count');
    
    if (notificationCount > 0) {
        if (!badge) {
            badge = document.createElement('span');
            badge.className = 'notification-count';
            notifTab.appendChild(badge);
        }
        badge.textContent = notificationCount;
    } else if (badge) {
        badge.remove();
    }
}

async function clearNotifications() {
    try {
        await fetch('/api/camera/notifications/clear', { method: 'POST' });
        notificationCount = 0;
        updateNotificationBadge();
        document.getElementById('notifications-list').innerHTML = '<div class="empty-state">No animal detections yet</div>';
    } catch (e) {
        console.error('Clear notifications error:', e);
    }
}

// Check for new notifications every 10 seconds
setInterval(loadNotifications, 10000);

// Update tab switching to load content
const originalTabBtns = document.querySelectorAll('.tab-btn');
originalTabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        const tabName = btn.dataset.tab;
        
        if (tabName === 'stocks') loadStocks();
        if (tabName === 'notifications') loadNotifications();
    });
});


// ===== REMOTE SLEEP CONTROL =====
let remoteSleepCheckInterval = null;

function checkRemoteSleepState() {
  fetch('/api/display/status')
    .then(r => r.json())
    .then(d => {
      if (d.sleeping && !isSleeping) {
        // Remote sleep command received
        toggleSleep();
      } else if (!d.sleeping && isSleeping) {
        // Remote wake command received
        toggleSleep();
      }
    })
    .catch(e => console.error('Remote sleep check error:', e));
}

// Check for remote sleep commands every 2 seconds
remoteSleepCheckInterval = setInterval(checkRemoteSleepState, 2000);

console.log('Remote sleep control listener started');

// ===== CAMERA =====
let cameraRefreshInterval = null;

async function loadCameraSnapshot() {
  try {
    const statusRes = await fetch('/api/camera/status');
    const status = await statusRes.json();
    
    const statusEl = document.getElementById('camera-status-text');
    const messageEl = document.getElementById('camera-message');
    
    if (!status.online) {
      statusEl.textContent = 'Offline';
      messageEl.textContent = status.message || 'Camera not reachable';
      return;
    }
    
    statusEl.textContent = 'Loading...';
    
    const snapshotRes = await fetch('/api/camera/snapshot');
    const data = await snapshotRes.json();
    
    if (data.success) {
      document.getElementById('camera-feed').src = data.snapshot;
      statusEl.textContent = 'Live';
      messageEl.textContent = 'Camera connected - Refreshing every second';
    } else {
      statusEl.textContent = 'RTSP Disabled';
      messageEl.textContent = data.message || 'Enable RTSP in Tapo app: Settings > Advanced > Camera Account';
    }
  } catch (e) {
    console.error('Camera error:', e);
    document.getElementById('camera-status-text').textContent = 'Error';
    document.getElementById('camera-message').textContent = 'Failed to connect to camera';
  }
}

function startCameraRefresh() {
  loadCameraSnapshot();
  if (cameraRefreshInterval) clearInterval(cameraRefreshInterval);
  cameraRefreshInterval = setInterval(loadCameraSnapshot, 1000);
}

function stopCameraRefresh() {
  if (cameraRefreshInterval) {
    clearInterval(cameraRefreshInterval);
    cameraRefreshInterval = null;
  }
}

// Update tab switching to handle camera
const originalTabSwitching = document.querySelectorAll('.tab-btn');
originalTabSwitching.forEach(btn => {
  btn.addEventListener('click', () => {
    const tabName = btn.dataset.tab;
    
    if (tabName === 'camera') {
      startCameraRefresh();
    } else {
      stopCameraRefresh();
    }
  });
});

// Manual refresh button
document.getElementById('refresh-camera')?.addEventListener('click', () => {
  loadCameraSnapshot();
});

// Load camera on page load if camera tab is active
if (document.getElementById('camera-tab').classList.contains('active')) {
  startCameraRefresh();
}

console.log('📷 Camera module loaded');
