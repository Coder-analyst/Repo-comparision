import React, { useState, useEffect, useRef } from 'react';
import { DiffEditor } from '@monaco-editor/react';
import io from 'socket.io-client';
import { Folder, FileCode, Check, Trash2, Plus, AlertCircle, Upload } from 'lucide-react';

const socket = io('http://localhost:3001');

const StatusIcon = ({ status }) => {
  if (status === 'added') return <Plus className="w-3 h-3 text-green-500" />;
  if (status === 'deleted') return <Trash2 className="w-3 h-3 text-red-500" />;
  if (status === 'modified') return <AlertCircle className="w-3 h-3 text-yellow-500" />;
  if (status === 'unchanged') return <Check className="w-3 h-3 text-gray-600" />;
  return null;
};

// Recursive file tree component
const FileTreeNode = ({ name, path, status, children, onSelect, selectedPath }) => {
  const [isOpen, setIsOpen] = useState(true);
  const isFolder = children && Object.keys(children).length > 0;

  // Determine overall folder status if applicable (simple logic: propagate up?)
  // For now, only files have status.

  return (
    <div className="pl-3">
      <div
        onClick={(e) => {
          e.stopPropagation();
          if (isFolder) setIsOpen(!isOpen);
          else onSelect(path);
        }}
        className={`
                   flex items-center gap-2 py-1 px-2 rounded cursor-pointer text-sm select-none
                   ${path === selectedPath ? 'bg-blue-900/40 text-blue-200' : 'text-gray-400 hover:bg-gray-800'}
                `}
      >
        {isFolder ? (
          <Folder className={`w-4 h-4 ${isOpen ? 'text-blue-400' : 'text-gray-600'}`} />
        ) : (
          <FileCode className="w-4 h-4 text-gray-500" />
        )}

        <span className={`flex-1 truncate ${status === 'modified' ? 'text-yellow-400' : ''}`}>
          {name}
        </span>

        {!isFolder && <StatusIcon status={status} />}
      </div>

      {isFolder && isOpen && (
        <div className="border-l border-gray-700 ml-2">
          {Object.keys(children).map(childName => (
            <FileTreeNode
              key={childName}
              name={childName}
              {...children[childName]}
              onSelect={onSelect}
              selectedPath={selectedPath}
            />
          ))}
        </div>
      )}
    </div>
  );
};

const buildTree = (flatList) => {
  const root = {};
  flatList.forEach(item => {
    const parts = item.path.split(/[\/\\]/); // supporting both separators
    let current = root;
    parts.forEach((part, index) => {
      if (!current[part]) {
        current[part] = {
          name: part,
          path: parts.slice(0, index + 1).join('/'),
          status: item.status,
          children: {}
        };
      }
      if (index === parts.length - 1) {
        // Leaf
        current[part].type = 'file';
        current[part].status = item.status;
      } else {
        current = current[part].children;
      }
    });
  });
  return root;
};


function App() {
  const [users, setUsers] = useState([]);

  const [leftUser, setLeftUser] = useState('');
  const [rightUser, setRightUser] = useState('');

  const [diffTree, setDiffTree] = useState([]); // Flat array from server
  const [fileTree, setFileTree] = useState({}); // Nested object
  const [selectedFile, setSelectedFile] = useState('');

  const [leftCode, setLeftCode] = useState('');
  const [rightCode, setRightCode] = useState('');

  const uploadRefA = useRef(null);
  const uploadRefB = useRef(null);

  // Initial Data Fetch & Listeners
  useEffect(() => {
    fetchUsers();

    socket.on('server:update', () => refreshTree());
    socket.on('server:refresh_users', () => { fetchUsers(); refreshTree(); });

    return () => {
      socket.off('server:update');
      socket.off('server:refresh_users');
    };
  }, [leftUser, rightUser]);

  const fetchUsers = () => {
    socket.emit('portal:get_active_files', (data) => {
      const uniqueUsers = [...new Set(data.map(d => d.user))];
      setUsers(uniqueUsers);
    });
  };

  const refreshTree = () => {
    if (leftUser && rightUser) {
      socket.emit('portal:compare_tree', { userA: leftUser, userB: rightUser }, (tree) => {
        setDiffTree(tree);
        setFileTree(buildTree(tree));
      });
    }
  };

  // Re-fetch tree when users change
  useEffect(() => {
    if (leftUser && rightUser) {
      refreshTree();
    } else {
      setDiffTree([]);
      setFileTree({});
    }
  }, [leftUser, rightUser]);

  // Fetch content when file selected
  useEffect(() => {
    if (!selectedFile) return;

    socket.emit('portal:get_file', { user: leftUser, filePath: selectedFile }, (d) => setLeftCode(d ? d.content : ''));
    socket.emit('portal:get_file', { user: rightUser, filePath: selectedFile }, (d) => setRightCode(d ? d.content : ''));

  }, [selectedFile, leftUser, rightUser]);

  // Upload Logic
  const handleFolderUpload = async (e, userName) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const fileData = [];

    // Process files
    for (let i = 0; i < files.length; i++) {
      const file = files[i];

      // Strict Ignore List
      if (file.webkitRelativePath.includes('/node_modules/') ||
        file.webkitRelativePath.includes('/.git/') ||
        file.webkitRelativePath.includes('/dist/') ||
        file.webkitRelativePath.includes('/.DS_Store')) {
        continue;
      }

      if (file.size > 2 * 1024 * 1024) continue;

      try {
        const text = await file.text();
        // Check for binary content (heuristic)
        if (text.includes('\0')) continue;

        const parts = file.webkitRelativePath.split('/');
        const relPath = parts.slice(1).join('/');

        if (relPath) {
          fileData.push({ path: relPath, content: text });
        }
      } catch (err) {
        // console.warn("Skipping file:", file.name);
      }
    }

    if (fileData.length === 0) {
      alert("No valid text files found in this folder.");
      e.target.value = null;
      return;
    }

    try {
      const res = await fetch('http://localhost:3001/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // Send exact userName (e.g. "Upload A")
        body: JSON.stringify({ user: userName, files: fileData })
      });

      if (!res.ok) throw new Error(await res.text());

      // 1. Force User List Refresh
      fetchUsers();

      // 2. Auto-Select correct pane
      if (userName === "Upload A") setLeftUser("Upload A");
      if (userName === "Upload B") setRightUser("Upload B");

      // 3. FORCE Tree Refresh Immediately (Handles Re-uploads)
      setTimeout(() => {
        const l = (userName === "Upload A") ? "Upload A" : leftUser;
        const r = (userName === "Upload B") ? "Upload B" : rightUser;

        if (l && r) {
          socket.emit('portal:compare_tree', { userA: l, userB: r }, (tree) => {
            setDiffTree(tree);
            setFileTree(buildTree(tree));
          });
        }
      }, 100);

      console.log(`Uploaded ${fileData.length} files to ${userName}`);

    } catch (err) {
      console.error("Upload Error:", err);
      alert(`Failed to upload to ${userName}. Ensure server is running.`);
    } finally {
      // Critical: Reset input so 'onChange' triggers if same folder selected again
      e.target.value = null;
    }
  };

  const getLanguage = (filename) => {
    if (!filename) return 'javascript';
    if (filename.endsWith('.js') || filename.endsWith('.jsx')) return 'javascript';
    if (filename.endsWith('.ts') || filename.endsWith('.tsx')) return 'typescript';
    if (filename.endsWith('.html')) return 'html';
    if (filename.endsWith('.css')) return 'css';
    if (filename.endsWith('.json')) return 'json';
    return 'javascript';
  };

  return (
    <div className="flex h-screen w-full bg-[#0d1117] text-[#c9d1d9] overflow-hidden font-sans">
      {/* Sidebar */}
      <div className="w-80 bg-[#161b22] border-r border-[#30363d] flex flex-col">
        <div className="p-4 border-b border-[#30363d] flex items-center gap-3">
          <div className="w-8 h-8 bg-blue-600 rounded-full flex items-center justify-center text-white font-bold text-lg">CP</div>
          <div>
            <div className="font-bold text-sm tracking-wide text-white">CONFLICT PREVENTER</div>
            <div className="text-[10px] text-gray-400">Deep Compare & Sync</div>
          </div>
        </div>

        {/* Upload Controls for Demo */}
        <div className="p-3 border-b border-[#30363d] grid grid-cols-2 gap-2">
          <button onClick={() => uploadRefA.current.click()} className="flex items-center justify-center gap-1 bg-[#21262d] hover:bg-[#30363d] text-xs py-2 rounded border border-gray-700 transition">
            <Upload size={12} /> Upload Folder A
          </button>
          <button onClick={() => uploadRefB.current.click()} className="flex items-center justify-center gap-1 bg-[#21262d] hover:bg-[#30363d] text-xs py-2 rounded border border-gray-700 transition">
            <Upload size={12} /> Upload Folder B
          </button>

          {/* Hidden Inputs */}
          <input
            type="file"
            ref={uploadRefA}
            className="hidden"
            webkitdirectory="" directory="" multiple
            onChange={(e) => handleFolderUpload(e, "Upload A")}
          />
          <input
            type="file"
            ref={uploadRefB}
            className="hidden"
            webkitdirectory="" directory="" multiple
            onChange={(e) => handleFolderUpload(e, "Upload B")}
          />
        </div>

        <div className="flex-1 overflow-y-auto p-2">
          {!leftUser || !rightUser ? (
            <div className="text-center mt-10 p-4 opacity-50 text-sm">
              Select two users above (or upload folders) to see the file tree structure.
            </div>
          ) : (
            <div className="space-y-1">
              {Object.keys(fileTree).map(key => (
                <FileTreeNode
                  key={key}
                  name={key}
                  {...fileTree[key]}
                  onSelect={setSelectedFile}
                  selectedPath={selectedFile}
                />
              ))}
            </div>
          )}
        </div>

        {/* Legend */}
        <div className="p-3 border-t border-[#30363d] bg-[#0d1117] flex justify-between text-[10px] text-gray-500">
          <div className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-green-500"></span> Added</div>
          <div className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-yellow-500"></span> Modified</div>
          <div className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-red-500"></span> Deleted</div>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 flex flex-col relative bg-[#0d1117]">
        {/* Top Control Bar */}
        <div className="h-16 bg-[#161b22] border-b border-[#30363d] flex items-center px-6 space-x-6 z-10 shadow-sm">
          {/* Left Selector */}
          <div className="flex flex-col">
            <span className="text-[10px] uppercase tracking-wider text-gray-500 font-bold mb-0.5">Left Source (Original)</span>
            <select
              className="bg-[#0d1117] border border-[#30363d] rounded px-3 py-1 text-sm focus:outline-none focus:border-blue-500 text-white min-w-[160px]"
              value={leftUser}
              onChange={e => setLeftUser(e.target.value)}
            >
              <option value="" disabled>Select Source</option>
              {users.map(u => <option key={u} value={u}>{u}</option>)}
            </select>
          </div>

          <div className="font-bold text-gray-600">VS</div>

          {/* Right Selector */}
          <div className="flex flex-col">
            <span className="text-[10px] uppercase tracking-wider text-gray-500 font-bold mb-0.5">Right Source (Modified)</span>
            <select
              className="bg-[#0d1117] border border-[#30363d] rounded px-3 py-1 text-sm focus:outline-none focus:border-blue-500 text-white min-w-[160px]"
              value={rightUser}
              onChange={e => setRightUser(e.target.value)}
            >
              <option value="" disabled>Select Source</option>
              {users.map(u => <option key={u} value={u}>{u}</option>)}
            </select>
          </div>

          <div className="flex-1 text-right">
            {selectedFile && (
              <span className="text-sm font-mono text-gray-400 bg-[#30363d] px-3 py-1 rounded">
                {selectedFile}
              </span>
            )}
          </div>
        </div>

        {/* Diff Editor */}
        <div className="flex-1 bg-[#0d1117] relative overflow-hidden">
          {selectedFile ? (
            <DiffEditor
              height="100%"
              theme="vs-dark"
              language={getLanguage(selectedFile)}
              original={leftCode}
              modified={rightCode}
              options={{
                readOnly: true,
                renderSideBySide: true,
                minimap: { enabled: false },
                params: {
                  scrollBeyondLastLine: false
                }
              }}
            />
          ) : (
            <div className="flex flex-col items-center justify-center h-full text-gray-600 space-y-4">
              <div className="p-6 bg-[#161b22] rounded-full border border-[#30363d]">
                <FileCode size={48} className="opacity-50" />
              </div>
              <div className="text-xl font-light">Select a file from the tree</div>
              <div className="text-sm opacity-60">Red = Deleted, Green = Added, Yellow = Modified</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default App;
