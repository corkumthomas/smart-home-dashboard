// Tapo camera integration using cloud API
const { cloudLogin, listDevicesByType, getDeviceDetails } = require('tp-link-tapo-connect');

let tapoConnection = null;
let cameraDevice = null;

async function initTapoCamera(email, password, cameraIP) {
  try {
    console.log('Connecting to Tapo cloud...');
    tapoConnection = await cloudLogin(email, password);
    
    console.log('Fetching camera list...');
    const cameras = await listDevicesByType(tapoConnection, 'SMART.IPCAMERA');
    
    // Find our specific camera by IP
    cameraDevice = cameras.find(cam => cam.deviceIp === cameraIP);
    
    if (!cameraDevice) {
      console.error('Camera not found in account. Available cameras:', 
        cameras.map(c => c.deviceIp).join(', '));
      return false;
    }
    
    console.log('✅ Tapo camera connected:', cameraDevice.alias);
    return true;
  } catch (error) {
    console.error('Tapo camera init error:', error.message);
    return false;
  }
}

async function getCameraSnapshot() {
  if (!cameraDevice) {
    throw new Error('Camera not initialized');
  }
  
  try {
    // Get camera details which includes snapshot URL
    const details = await getDeviceDetails(tapoConnection, cameraDevice.deviceId);
    return details;
  } catch (error) {
    throw new Error('Failed to get camera snapshot: ' + error.message);
  }
}

module.exports = {
  initTapoCamera,
  getCameraSnapshot
};
