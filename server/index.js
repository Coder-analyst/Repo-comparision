const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { createClient } = require('redis');
const cors = require('cors');
const bodyParser = require('body-parser');

const app = express();
app.use(cors());
app.use(express.json({ limit: '200mb' }));
app.use(express.urlencoded({ limit: '200mb', extended: true }));

const server = http.createServer(app);
const io = new Server(server, {
    maxHttpBufferSize: 1e8, // 100 MB
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    }
});

// Redis setup
const redisClient = createClient();
let redisConnected = false;

// In-memory fallback
const memoryStore = new Map();

redisClient.on('error', (err) => {
    // console.log('Redis Client Error', err.code); 
});

(async () => {
    try {
        await redisClient.connect();
        console.log('Connected to Redis');
        redisConnected = true;
    } catch (e) {
        console.log('Redis Connection Failed. Using In-Memory Fallback.');
        redisConnected = false;
    }
})();

// Helper to get all keys for a user
async function getUserKeys(user) {
    const prefix = `session:${user}:`;
    if (redisConnected) {
        try {
            return await redisClient.keys(`${prefix}*`);
        } catch (e) { return []; }
    } else {
        return Array.from(memoryStore.keys()).filter(k => k.startsWith(prefix));
    }
}

async function getValue(key) {
    if (redisConnected) {
        try {
            return await redisClient.get(key);
        } catch (e) { return null; }
    } else {
        const v = memoryStore.get(key);
        return v ? JSON.stringify(v) : null;
    }
}

async function setValue(key, val) {
    if (redisConnected) {
        await redisClient.set(key, val);
    } else {
        memoryStore.set(key, JSON.parse(val));
    }
}

// REST Upload Endpoint
app.post('/upload', async (req, res) => {
    const { user, files } = req.body; // files: [{path, content}]
    console.log(`Received bulk upload for ${user}: ${files.length} files`);

    // Clear previous keys for this user (Snapshot mode)
    const oldKeys = await getUserKeys(user);
    if (redisConnected) {
        for (const k of oldKeys) await redisClient.del(k);
    } else {
        oldKeys.forEach(k => memoryStore.delete(k));
    }

    for (const file of files) {
        const key = `session:${user}:${file.path}`;
        await setValue(key, JSON.stringify({ content: file.content, timestamp: Date.now() }));
    }

    // Broadcast refresh
    io.emit('server:refresh_users');
    res.send({ success: true });
});

io.on('connection', (socket) => {
    console.log('New client connected:', socket.id);

    socket.on('tracker:update', async (data) => {
        const { user, filePath, content, timestamp } = data;
        const key = `session:${user}:${filePath}`;

        await setValue(key, JSON.stringify({ content, timestamp }));
        io.emit('server:update', { user, filePath, timestamp });
    });

    socket.on('portal:get_file', async ({ user, filePath }, callback) => {
        const key = `session:${user}:${filePath}`;
        const raw = await getValue(key);
        callback(raw ? JSON.parse(raw) : null);
    });

    socket.on('portal:get_active_files', async (callback) => {
        let keys = [];
        if (redisConnected) {
            keys = await redisClient.keys('session:*:*');
        } else {
            keys = Array.from(memoryStore.keys());
        }

        const result = keys.map(k => {
            const parts = k.split(':');
            return { user: parts[1], filePath: parts.slice(2).join(':') };
        });
        callback(result);
    });

    // NEW: Tree Comparison Logic
    socket.on('portal:compare_tree', async ({ userA, userB }, callback) => {
        try {
            console.log(`Comparing ${userA} vs ${userB}`);

            // 1. Get all file paths for A
            const keysA = await getUserKeys(userA);
            // Normalize paths: strip prefix "session:User:"
            const prefixA = `session:${userA}:`;
            const pathsA = keysA.map(k => k.substring(prefixA.length));

            // 2. Get all file paths for B
            const keysB = await getUserKeys(userB);
            const prefixB = `session:${userB}:`;
            const pathsB = keysB.map(k => k.substring(prefixB.length));

            // 3. Union of paths
            const allPaths = new Set([...pathsA, ...pathsB]);

            const tree = [];

            for (const p of allPaths) {
                const inA = pathsA.includes(p);
                const inB = pathsB.includes(p);

                let status = 'unchanged';

                if (inA && !inB) {
                    status = 'deleted';
                } else if (!inA && inB) {
                    status = 'added';
                } else {
                    // In both. Check content.
                    const valA = await getValue(`session:${userA}:${p}`);
                    const valB = await getValue(`session:${userB}:${p}`);

                    const jsonA = valA ? JSON.parse(valA) : {};
                    const jsonB = valB ? JSON.parse(valB) : {};

                    if (jsonA.content !== jsonB.content) {
                        status = 'modified';
                    }
                }

                tree.push({ path: p, status });
            }

            callback(tree.sort((a, b) => a.path.localeCompare(b.path)));
        } catch (err) {
            console.error("Comparison Error:", err);
            callback([]);
        }
    });

    socket.on('disconnect', () => {
        // console.log('Client disconnected');
    });
});

const PORT = 3001;
server.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
