const { connectChat } = require('../chat/chatController');

class ChatViewProvider {
  resolveWebviewView(view) {
    connectChat(view);
    view.webview.html = this._getHtmlForWebview();
  }

  _getHtmlForWebview() {
    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>CodeSentinel Chat</title>
    <style>
        * {
            margin: 0;
            padding: 0;
            box-sizing: border-box;
        }

        body {
            font-family: var(--vscode-font-family);
            color: var(--vscode-foreground);
            background: var(--vscode-editor-background);
            display: flex;
            flex-direction: column;
            height: 100vh;
            font-size: 13px;
        }

        .header {
            padding: 12px;
            background: var(--vscode-sideBar-background);
            border-bottom: 1px solid var(--vscode-panel-border);
            display: flex;
            justify-content: space-between;
            align-items: center;
        }

        .header h3 {
            font-size: 13px;
            font-weight: 600;
        }

        .header-actions {
            display: flex;
            gap: 6px;
        }

        .icon-btn {
            background: none;
            border: none;
            color: var(--vscode-foreground);
            cursor: pointer;
            padding: 4px 8px;
            border-radius: 3px;
            font-size: 16px;
        }

        .icon-btn:hover {
            background: var(--vscode-toolbar-hoverBackground);
        }

        .messages {
            flex: 1;
            overflow-y: auto;
            padding: 12px;
            display: flex;
            flex-direction: column;
            gap: 10px;
        }

        .message {
            padding: 8px 12px;
            border-radius: 6px;
            line-height: 1.5;
            white-space: pre-wrap;
            word-wrap: break-word;
            max-width: 90%;
        }

        .message.user {
            align-self: flex-end;
            background: var(--vscode-button-background);
            color: var(--vscode-button-foreground);
        }

        .message.assistant {
            align-self: flex-start;
            background: var(--vscode-input-background);
            border: 1px solid var(--vscode-input-border);
        }

        .typing {
            display: none;
            padding: 8px 12px;
            background: var(--vscode-input-background);
            border-radius: 6px;
            align-self: flex-start;
        }

        .typing span {
            display: inline-block;
            width: 6px;
            height: 6px;
            border-radius: 50%;
            background: var(--vscode-foreground);
            opacity: 0.4;
            animation: typing 1.4s infinite;
        }

        .typing span:nth-child(2) { animation-delay: 0.2s; }
        .typing span:nth-child(3) { animation-delay: 0.4s; }

        @keyframes typing {
            0%, 60%, 100% { opacity: 0.4; }
            30% { opacity: 1; }
        }

        .input-area {
            padding: 12px;
            background: var(--vscode-sideBar-background);
            border-top: 1px solid var(--vscode-panel-border);
        }

        #input {
            width: 100%;
            padding: 8px;
            background: var(--vscode-input-background);
            color: var(--vscode-input-foreground);
            border: 1px solid var(--vscode-input-border);
            border-radius: 4px;
            font-family: var(--vscode-font-family);
            font-size: 13px;
            resize: none;
            min-height: 34px;
            max-height: 100px;
        }

        #input:focus {
            outline: 1px solid var(--vscode-focusBorder);
        }

        .empty {
            text-align: center;
            padding: 40px 20px;
            color: var(--vscode-descriptionForeground);
        }

        .empty-icon {
            font-size: 32px;
            margin-bottom: 12px;
        }
        @media (prefers-reduced-motion: reduce) {
            .typing span { animation: none; }
        }
    </style>
</head>
<body>
    <div class="header">
        <h3>💬 AI Chat</h3>
        <div class="header-actions">
            <button class="icon-btn" onclick="vscode.postMessage({ command: 'buildProject' })" title="Build Project" aria-label="Build Project">＋</button>
            <button class="icon-btn" onclick="openPopout()" title="Open in new panel">🗗</button>
            <button class="icon-btn" onclick="clearChat()" title="Clear chat">🔄</button>
        </div>
    </div>

    <div class="messages" id="messages">
        <div class="empty">
            <div class="empty-icon">🤖</div>
            <p><strong>CodeSentinel AI</strong></p>
            <p style="margin-top: 8px; font-size: 12px;">Type "help" for commands</p>
        </div>
        <div class="typing" id="typing">
            <span></span><span></span><span></span>
        </div>
    </div>

    <div class="input-area">
        <textarea id="input" aria-label="Command or question" placeholder="Ask me anything..." rows="1"></textarea>
    </div>

    <script>
        const vscode = acquireVsCodeApi();
        const messages = document.getElementById('messages');
        const input = document.getElementById('input');
        const typing = document.getElementById('typing');

        // Auto-resize textarea
        input.addEventListener('input', () => {
            input.style.height = 'auto';
            input.style.height = input.scrollHeight + 'px';
        });

        // Send on Enter (Shift+Enter for newline)
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendMessage();
            }
        });

        function sendMessage() {
            const text = input.value.trim();
            if (!text) return;

            vscode.postMessage({ command: 'sendMessage', text });
            input.value = '';
            input.style.height = 'auto';
        }

        function clearChat() {
            vscode.postMessage({ command: 'clearChat' });
        }

        function openPopout() {
            vscode.postMessage({ command: 'openFullPanel' });
        }

        window.addEventListener('message', (event) => {
            const msg = event.data;

            switch (msg.command) {
                case 'addMessage':
                    addMessage(msg.message);
                    break;
                case 'showTyping':
                    typing.style.display = 'block';
                    scrollToBottom();
                    break;
                case 'hideTyping':
                    typing.style.display = 'none';
                    break;
                case 'chatCleared':
                    messages.replaceChildren(typing);
                    typing.style.display = 'none';
                    break;
                case 'restoreHistory':
                    messages.replaceChildren(typing);
                    msg.messages.forEach(addMessage);
                    break;
            }
        });

        // NEW: Signal ready for hydration
        vscode.postMessage({ command: 'webviewLoaded' });

        function addMessage(message) {
            const empty = document.querySelector('.empty');
            if (empty) empty.remove();

            const div = document.createElement('div');
            div.className = \`message \${message.role}\`;
            div.textContent = message.content;

            messages.insertBefore(div, typing);
            scrollToBottom();
        }

        function scrollToBottom() {
            messages.scrollTop = messages.scrollHeight;
        }
    </script>
</body>
</html>`;
  }
}

module.exports = ChatViewProvider;
