#!/bin/bash
cd "$(dirname "$0")"

# Ensure executable permissions on start_mac.command
chmod +x ./start_mac.command 2>/dev/null || true

# Run launcher
./start_mac.command
