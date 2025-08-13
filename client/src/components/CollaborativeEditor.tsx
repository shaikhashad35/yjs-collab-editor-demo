import { useEffect, useRef, useState } from 'react';
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';

interface UserState {
  name: string;
  color: string;
  cursor?: { start: number; end: number };
}

const CollaborativeEditor = () => {
  const editorRef = useRef<HTMLDivElement>(null);
  const cursorContainerRef = useRef<HTMLDivElement>(null);
  const yDoc = useRef<Y.Doc>(new Y.Doc());
  const wsProviderRef = useRef<WebsocketProvider | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [users, setUsers] = useState<Map<number, UserState>>(new Map());
  const localUserRef = useRef<UserState>({
    name: `User ${Math.floor(Math.random() * 100000)}`,
    color: `#${Math.floor(Math.random()*16777215).toString(16)}`
  });

  useEffect(() => {
    if (!editorRef.current) return;

    const doc = yDoc.current;
    const wsProvider = new WebsocketProvider(
      'ws://localhost:1234',
      'collaborative-editor-demo',
      doc,
      { connect: true }
    );
    wsProviderRef.current = wsProvider;

    // Set up awareness
    const awareness = wsProvider.awareness;
    awareness.setLocalState({
      user: localUserRef.current
    });

    // Handle connection status
    wsProvider.on('status', ({ status }: { status: string }) => {
      setIsConnected(status === 'connected');
    });

    // Enhanced awareness change handler
    const handleAwarenessChange = () => {
      const states = Array.from(awareness.getStates().entries());
      const newUsers = new Map<number, UserState>();
      states.forEach(([clientId, state]) => {
        if (state.user) {
          newUsers.set(clientId, state.user as UserState);
        }
      });
      setUsers(newUsers);
      
      // Update remote cursors
      requestAnimationFrame(() => {
        renderRemoteCursors(newUsers, awareness.clientID);
      });
    };

    awareness.on('change', handleAwarenessChange);

    // Create a shared text type
    const yText = doc.getText('shared-text');

    // Function to save selection and broadcast cursor position
    const saveSelection = () => {
      const selection = window.getSelection();
      if (selection && editorRef.current && selection.rangeCount > 0) {
        const range = selection.getRangeAt(0);
        const cursor = {
          start: getTextOffset(editorRef.current, range.startContainer, range.startOffset),
          end: getTextOffset(editorRef.current, range.endContainer, range.endOffset)
        };
        
        // Update local user's cursor position
        localUserRef.current.cursor = cursor;
        awareness.setLocalState({
          user: localUserRef.current
        });
      }
    };

    // Enhanced remote cursor rendering
    const renderRemoteCursors = (currentUsers: Map<number, UserState>, localClientId: number) => {
      if (!editorRef.current || !cursorContainerRef.current) return;

      // Clear existing cursors
      while (cursorContainerRef.current.firstChild) {
        cursorContainerRef.current.removeChild(cursorContainerRef.current.firstChild);
      }
      
      // Render each remote user's cursor
      currentUsers.forEach((user, clientId) => {
        if (clientId !== localClientId && user.cursor) {
          const cursor = createCursorElement(user);
          const [node, offset] = getNodeAndOffset(editorRef.current!, user.cursor.start);
          
          if (node && node.parentElement) {
            const range = document.createRange();
            range.setStart(node, offset);
            const rect = range.getBoundingClientRect();
            const editorRect = editorRef.current!.getBoundingClientRect();
            
            cursor.style.left = `${rect.left - editorRect.left}px`;
            cursor.style.top = `${rect.top - editorRect.top}px`;
            
            cursorContainerRef.current.appendChild(cursor);
          }
        }
      });
    };

    // Enhanced update function
    const updateEditor = () => {
      if (editorRef.current && editorRef.current.textContent !== yText.toString()) {
        const isEditorFocused = document.activeElement === editorRef.current;
        if (isEditorFocused) saveSelection();
        editorRef.current.textContent = yText.toString();
        if (isEditorFocused) restoreSelection();
      }
    };

    // Enhanced input handler
    const handleInput = (e: Event) => {
      const target = e.target as HTMLDivElement;
      const currentContent = target.textContent || '';
      
      if (yText.toString() !== currentContent) {
        doc.transact(() => {
          const delta = findTextDelta(yText.toString(), currentContent);
          if (delta) {
            if (delta.delete > 0) {
              yText.delete(delta.index, delta.delete);
            }
            if (delta.insert) {
              yText.insert(delta.index, delta.insert);
            }
          }
        });
      }
      
      requestAnimationFrame(saveSelection);
    };

    // Set up event listeners
    editorRef.current.addEventListener('input', handleInput);
    editorRef.current.addEventListener('keyup', saveSelection);
    editorRef.current.addEventListener('mouseup', saveSelection);
    editorRef.current.addEventListener('blur', saveSelection);
    editorRef.current.addEventListener('focus', saveSelection);

    // Handle scroll synchronization
    const handleScroll = () => {
      if (cursorContainerRef.current && editorRef.current) {
        cursorContainerRef.current.style.transform = 
          `translateY(${-editorRef.current.scrollTop}px)`;
      }
    };
    editorRef.current.addEventListener('scroll', handleScroll);

    // Observe text changes
    yText.observe(updateEditor);

    // Make the div editable
    editorRef.current.contentEditable = 'true';

    return () => {
      if (wsProviderRef.current) {
        wsProviderRef.current.destroy();
      }
      if (editorRef.current) {
        editorRef.current.removeEventListener('input', handleInput);
        editorRef.current.removeEventListener('keyup', saveSelection);
        editorRef.current.removeEventListener('mouseup', saveSelection);
        editorRef.current.removeEventListener('blur', saveSelection);
        editorRef.current.removeEventListener('focus', saveSelection);
        editorRef.current.removeEventListener('scroll', handleScroll);
      }
      awareness.off('change', handleAwarenessChange);
    };
  }, []);

  return (
    <div className="collaborative-editor">
      <h2>Collaborative Editor</h2>
      <div className="status-bar">
        <span className={`connection-status ${isConnected ? 'connected' : 'disconnected'}`}>
          {isConnected ? '🟢 Connected' : '🔴 Disconnected'}
        </span>
        <span className="active-users">
          {Array.from(users.values()).map(user => (
            <span
              key={user.name}
              className="user-badge"
              style={{ backgroundColor: user.color + '33', color: user.color }}
            >
              {user.name}
            </span>
          ))}
        </span>
      </div>
      <div className="editor-wrapper">
        <div
          ref={editorRef}
          className="editor-content"
          style={{
            border: '1px solid #ccc',
            padding: '10px',
            minHeight: '200px',
            margin: '10px 0',
            whiteSpace: 'pre-wrap',
            outline: 'none',
            position: 'relative',
            overflow: 'auto'
          }}
        />
        <div
          ref={cursorContainerRef}
          className="cursor-container"
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            pointerEvents: 'none',
            overflow: 'hidden'
          }}
        />
      </div>
    </div>
  );
};

// Helper function to create cursor element
function createCursorElement(user: UserState): HTMLDivElement {
  const cursor = document.createElement('div');
  cursor.className = 'remote-cursor';
  
  // Create the flag element (contains name)
  const flag = document.createElement('div');
  flag.className = 'remote-cursor-flag';
  flag.textContent = user.name;
  flag.style.backgroundColor = user.color;
  flag.style.color = '#fff';
  flag.style.padding = '2px 4px';
  flag.style.borderRadius = '3px';
  flag.style.fontSize = '12px';
  flag.style.position = 'absolute';
  flag.style.top = '-20px';
  flag.style.left = '0';
  flag.style.whiteSpace = 'nowrap';
  
  // Create the caret element
  const caret = document.createElement('div');
  caret.className = 'remote-cursor-caret';
  caret.style.width = '2px';
  caret.style.height = '1.2em';
  caret.style.backgroundColor = user.color;
  
  cursor.appendChild(flag);
  cursor.appendChild(caret);
  
  return cursor;
}

// Helper function to find the difference between two strings
function findTextDelta(oldText: string, newText: string) {
  let i = 0;
  const minLength = Math.min(oldText.length, newText.length);
  
  // Find first difference
  while (i < minLength && oldText[i] === newText[i]) i++;
  
  if (i === oldText.length && i === newText.length) return null;
  
  // Calculate deletion
  let deleteCount = 0;
  let oldIndex = i;
  while (oldIndex < oldText.length && oldText[oldIndex] !== newText[i]) {
    deleteCount++;
    oldIndex++;
  }
  
  // Calculate insertion
  const insertText = newText.slice(i, i + (newText.length - oldText.length + deleteCount));
  
  return {
    index: i,
    delete: deleteCount,
    insert: insertText
  };
}

// Helper function to get text offset for a node
function getTextOffset(root: Node, node: Node, offset: number): number {
  let total = 0;
  
  function dfs(current: Node): boolean {
    if (current === node) {
      total += offset;
      return true;
    }
    
    if (current.nodeType === Node.TEXT_NODE) {
      total += current.textContent?.length || 0;
    } else {
      for (const child of Array.from(current.childNodes)) {
        if (dfs(child)) return true;
      }
    }
    return false;
  }
  
  dfs(root);
  return total;
}

// Helper function to get node and offset from text position
function getNodeAndOffset(root: Node, offset: number): [Node | null, number] {
  let current = 0;
  
  function dfs(node: Node): [Node | null, number] | null {
    if (node.nodeType === Node.TEXT_NODE) {
      const length = node.textContent?.length || 0;
      if (current + length >= offset) {
        return [node, offset - current];
      }
      current += length;
    } else {
      for (const child of Array.from(node.childNodes)) {
        const result = dfs(child);
        if (result) return result;
      }
    }
    return null;
  }
  
  const result = dfs(root);
  return result || [null, 0];
}

export default CollaborativeEditor;