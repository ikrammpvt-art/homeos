#!/bin/bash
# Move to the directory containing this script
cd "$(dirname "$0")"

clear
echo "=========================================================="
echo "   HOMEOS (homeos.in) - Classical Homeopathy EMR & SaaS   "
echo "=========================================================="
echo ""

# 1. Check for Node.js
if ! command -v node >/dev/null 2>&1; then
    echo "❌ Node.js is not installed on this Mac."
    echo "👉 Please install Node.js v20+ or v24 from https://nodejs.org/"
    echo ""
    read -p "Press Enter to exit..."
    exit 1
fi

echo "✅ Node.js detected: $(node -v)"
echo "✅ npm detected: $(npm -v)"
echo ""

# 2. Check if dependencies are installed
if [ ! -d "node_modules" ]; then
    echo "📦 First time setup: Installing npm packages..."
    npm install
    echo "✅ Packages installed successfully."
    echo ""
fi

# 3. Ensure master repertory database is uncompressed
if [ ! -f "data/homeopathy_master.db" ]; then
    if [ -f "data/homeopathy_master.db.gz" ]; then
        echo "🗄️ Decompressing master repertory database (37 MB gz -> 143 MB db)..."
        gzip -dk data/homeopathy_master.db.gz
        echo "✅ Database decompressed."
        echo ""
    else
        echo "⚠️ Warning: data/homeopathy_master.db not found. Rebuilding database..."
        python3 scripts/build_super_database.py
    fi
fi

# 4. Open browser automatically after 2 seconds
(sleep 2 && open "http://localhost:3000") &

# 5. Start Vite Dev Server with native SQLite repertory API
echo "🚀 Starting Homeos on http://localhost:3000 ..."
echo "👉 Press Ctrl+C in this terminal window anytime to stop."
echo ""
npm run dev
