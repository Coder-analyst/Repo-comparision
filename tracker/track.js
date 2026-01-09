const io = require('socket.io-client');
const fs = require('fs');
const path = require('path');
const yargs = require('yargs/yargs');
const { hideBin } = require('yargs/helpers');

const argv = yargs(hideBin(process.argv))
    .option('user', { type: 'string', description: 'User Name', demandOption: true })
    .option('dir', { type: 'string', description: 'Directory to watch', default: '.' })
    .option('server', { type: 'string', description: 'Server URL', default: 'http://localhost:3001' })
    .argv;

const { user, dir, server } = argv;
const absoluteDir = path.resolve(dir);

const socket = io(server);

// Initial scan
function initialScan(dir) {
    fs.readdir(dir, { withFileTypes: true }, (err, entries) => {
        if (err) return;
        entries.forEach(entry => {
            const fullPath = path.join(dir, entry.name);
            // Ensure we use the relative path from the root watched directory
            const relativePath = path.relative(absoluteDir, fullPath);

            // Skip common ignored
            if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === '.env' || entry.name === '.DS_Store') return;

            if (entry.isDirectory()) {
                initialScan(fullPath);
            } else {
                fs.readFile(fullPath, 'utf-8', (err, content) => {
                    if (err) return;
                    if (/[\x00-\x08\x0E-\x1F]/.test(content.slice(0, 100))) return;

                    socket.emit('tracker:update', {
                        user,
                        filePath: relativePath.replace(/\\/g, '/'),
                        content,
                        timestamp: Date.now()
                    });
                    console.log(`Sent initial state for: ${relativePath}`);
                });
            }
        });
    });
}

socket.on('connect', () => {
    console.log(`Connected to sync server at ${server}`);
    console.log(`Tracking changes for user: "${user}" in: ${absoluteDir}`);
    initialScan(absoluteDir);
});

socket.on('disconnect', () => {
    console.log('Disconnected from server');
});

console.log(`Starting native file watcher on ${absoluteDir}...`);

let debounceTimer = null;
const pendingFiles = new Set();

function processUpdates() {
    pendingFiles.forEach(filename => {
        const filePath = path.join(absoluteDir, filename);

        // Skip common ignored
        if (filename.includes('node_modules') || filename.includes('.git') || filename.includes('.env') || filename.endsWith('.DS_Store')) {
            return;
        }

        fs.stat(filePath, (err, stats) => {
            if (err) return; // Deleted
            if (stats.isDirectory()) return;

            fs.readFile(filePath, 'utf-8', (err, content) => {
                if (err) return;

                // Simple binary check
                if (/[\x00-\x08\x0E-\x1F]/.test(content.slice(0, 100))) return;

                socket.emit('tracker:update', {
                    user,
                    filePath: filename.replace(/\\/g, '/'),
                    content,
                    timestamp: Date.now()
                });
                console.log(`Sent update for: ${filename}`);
            });
        });
    });
    pendingFiles.clear();
}

try {
    fs.watch(absoluteDir, { recursive: true }, (eventType, filename) => {
        if (!filename) return;
        pendingFiles.add(filename);

        // Simple debounce
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(processUpdates, 100);
    });
} catch (e) {
    console.error('Watch error:', e.message);
}
