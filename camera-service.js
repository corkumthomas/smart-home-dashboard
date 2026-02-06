const tf = require('@tensorflow/tfjs-node');
const cocoSsd = require('@tensorflow-models/coco-ssd');
const axios = require('axios');
const { createCanvas, loadImage } = require('canvas');
const fs = require('fs');

class CameraService {
  constructor() {
    this.model = null;
    this.cameraConfig = null;
    this.detectionInterval = null;
    this.notifications = [];
    this.lastDetections = {};
    this.notificationCooldown = 60000; // 1 minute cooldown between notifications
  }

  async initialize() {
    console.log('Loading COCO-SSD model for object detection...');
    this.model = await cocoSsd.load();
    console.log('Model loaded successfully');
    
    // Load camera config
    this.loadCameraConfig();
  }

  loadCameraConfig() {
    const configPath = '/home/invertercompany/smart-home-dashboard/camera-config.json';
    try {
      if (fs.existsSync(configPath)) {
        this.cameraConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));
        console.log('Camera config loaded:', this.cameraConfig.name);
      } else {
        // Default config for when camera arrives
        this.cameraConfig = {
          name: 'Tapo C310',
          enabled: false,
          host: '192.168.1.XXX', // Update when camera arrives
          rtspUrl: 'rtsp://username:password@192.168.1.XXX:554/stream1',
          snapshotUrl: 'http://192.168.1.XXX/snap.jpg',
          detectAnimals: true,
          notifyOn: ['raccoon', 'skunk'], // Don't notify for dog
          detectionInterval: 5000 // Check every 5 seconds
        };
        fs.writeFileSync(configPath, JSON.stringify(this.cameraConfig, null, 2));
        console.log('Default camera config created. Update when C310 arrives.');
      }
    } catch (e) {
      console.error('Camera config error:', e.message);
    }
  }

  async getSnapshot() {
    if (!this.cameraConfig || !this.cameraConfig.enabled) {
      return null;
    }

    try {
      // Try RTSP snapshot first, fallback to HTTP snapshot
      const response = await axios.get(this.cameraConfig.snapshotUrl, {
        responseType: 'arraybuffer',
        timeout: 5000,
        auth: this.cameraConfig.username && this.cameraConfig.password ? {
          username: this.cameraConfig.username,
          password: this.cameraConfig.password
        } : undefined
      });
      
      return Buffer.from(response.data, 'binary');
    } catch (e) {
      console.error('Snapshot error:', e.message);
      return null;
    }
  }

  async detectAnimals(imageBuffer) {
    if (!this.model || !imageBuffer) return [];

    try {
      const image = await loadImage(imageBuffer);
      const canvas = createCanvas(image.width, image.height);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);

      const predictions = await this.model.detect(canvas);
      
      // Filter for animals we care about
      const animalMap = {
        'dog': 'dog',
        'cat': 'cat',
        'bear': 'raccoon', // COCO-SSD doesn't have raccoon, using bear as proxy
        'bird': 'bird'
      };

      const detectedAnimals = predictions
        .filter(p => animalMap[p.class] && p.score > 0.5)
        .map(p => ({
          animal: animalMap[p.class],
          confidence: p.score,
          bbox: p.bbox,
          timestamp: new Date()
        }));

      return detectedAnimals;
    } catch (e) {
      console.error('Detection error:', e.message);
      return [];
    }
  }

  async checkForAnimals() {
    if (!this.cameraConfig || !this.cameraConfig.enabled || !this.cameraConfig.detectAnimals) {
      return;
    }

    const snapshot = await this.getSnapshot();
    if (!snapshot) return;

    const detections = await this.detectAnimals(snapshot);
    
    for (const detection of detections) {
      const shouldNotify = this.cameraConfig.notifyOn.includes(detection.animal);
      const lastNotif = this.lastDetections[detection.animal];
      const cooldownExpired = !lastNotif || (Date.now() - lastNotif) > this.notificationCooldown;

      if (shouldNotify && cooldownExpired) {
        const notification = {
          id: Date.now(),
          type: 'animal-detection',
          animal: detection.animal,
          confidence: (detection.confidence * 100).toFixed(1),
          timestamp: new Date().toISOString(),
          message: `${detection.animal.charAt(0).toUpperCase() + detection.animal.slice(1)} detected with ${(detection.confidence * 100).toFixed(0)}% confidence`
        };

        this.notifications.unshift(notification);
        this.notifications = this.notifications.slice(0, 50); // Keep last 50
        this.lastDetections[detection.animal] = Date.now();
        
        console.log('🚨 ALERT:', notification.message);
      }
    }
  }

  startDetection() {
    if (this.detectionInterval) return;
    
    const interval = this.cameraConfig?.detectionInterval || 5000;
    this.detectionInterval = setInterval(() => {
      this.checkForAnimals().catch(console.error);
    }, interval);
    
    console.log(`Animal detection started (checking every ${interval}ms)`);
  }

  stopDetection() {
    if (this.detectionInterval) {
      clearInterval(this.detectionInterval);
      this.detectionInterval = null;
      console.log('Animal detection stopped');
    }
  }

  getNotifications() {
    return this.notifications;
  }

  clearNotifications() {
    this.notifications = [];
  }

  updateConfig(config) {
    this.cameraConfig = { ...this.cameraConfig, ...config };
    const configPath = '/home/invertercompany/smart-home-dashboard/camera-config.json';
    fs.writeFileSync(configPath, JSON.stringify(this.cameraConfig, null, 2));
    console.log('Camera config updated');
    
    if (this.cameraConfig.enabled && this.cameraConfig.detectAnimals) {
      this.startDetection();
    } else {
      this.stopDetection();
    }
  }

  getConfig() {
    return this.cameraConfig;
  }
}

module.exports = CameraService;
