#!/bin/bash
# Find the original clean server from backups
if [ -f server.js.backup ]; then
    # Get just the original working code (first 344 lines was the known good version)
    head -344 server.js.backup > server-clean.js
    
    # Test it
    if node -c server-clean.js 2>/dev/null; then
        echo 'Clean server validated!'
        cp server-clean.js server.js
        node server.js > /tmp/dashboard.log 2>&1 &
        sleep 3
        if curl -s http://localhost:8080/api/devices > /dev/null 2>&1; then
            echo 'Server started successfully!'
            exit 0
        fi
    fi
fi

echo 'Could not restore server'
exit 1
