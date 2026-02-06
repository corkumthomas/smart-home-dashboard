#!/usr/bin/env python3
import base64
from pytapo import Tapo
import sys
import json
import time

try:
    # Connect to Tapo camera
    tapo = Tapo("192.168.1.187", "thomas.c@vpwrtech.com", "mucpom-medHu3-fivxuf")
    
    # Get snapshot
    snapshot = tapo.getSnapshot()
    
    # Convert to base64
    snapshot_b64 = base64.b64encode(snapshot).decode("utf-8")
    
    # Return as JSON
    result = {
        "success": True,
        "image": snapshot_b64,
        "timestamp": int(time.time())
    }
    print(json.dumps(result))
    
except Exception as e:
    result = {
        "success": False,
        "error": str(e)
    }
    print(json.dumps(result))
    sys.exit(1)
