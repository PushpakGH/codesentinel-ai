const vscode = require('vscode');
const { connectChat } = require('../chat/chatController');

class ChatPanelManager {
  createOrShow() {
    if (this.panel) {
      this.panel.reveal(vscode.ViewColumn.Two);
      return;
    }
    const panel = vscode.window.createWebviewPanel('codesentinelChat', 'CodeSentinel Chat', vscode.ViewColumn.Two,
      { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [] });
    this.panel = panel;
    connectChat(panel);
    panel.onDidDispose(() => { this.panel = null; });
    panel.webview.html = this.getHtmlContent();
  }

  getHtmlContent() {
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
        }

        .chat-header {
            padding: 15px;
            background: var(--vscode-editor-inactiveSelectionBackground);
            border-bottom: 1px solid var(--vscode-panel-border);
        }

        .chat-header h2 {
            font-size: 18px;
            color: var(--vscode-textLink-foreground);
        }

        .chat-messages {
            flex: 1;
            overflow-y: auto;
            padding: 20px;
            display: flex;
            flex-direction: column;
            gap: 15px;
        }

        .message {
            max-width: 80%;
            padding: 12px 16px;
            border-radius: 8px;
            line-height: 1.6;
            white-space: pre-wrap;
            word-wrap: break-word;
        }

        .message.user {
            align-self: flex-end;
            background: var(--vscode-textLink-foreground);
            color: white;
        }

        .message.assistant {
            align-self: flex-start;
            background: var(--vscode-editor-inactiveSelectionBackground);
        }

        .typing-indicator {
            display: none;
            align-self: flex-start;
            padding: 12px 16px;
            background: var(--vscode-editor-inactiveSelectionBackground);
            border-radius: 8px;
        }

        .typing-indicator span {
            display: inline-block;
            width: 8px;
            height: 8px;
            border-radius: 50%;
            background: var(--vscode-foreground);
            opacity: 0.4;
            animation: typing 1.4s infinite;
        }

        .typing-indicator span:nth-child(2) {
            animation-delay: 0.2s;
        }

        .typing-indicator span:nth-child(3) {
            animation-delay: 0.4s;
        }

        @keyframes typing {
            0%, 60%, 100% { opacity: 0.4; }
            30% { opacity: 1; }
        }

        .chat-input-container {
            padding: 15px;
            background: var(--vscode-editor-inactiveSelectionBackground);
            border-top: 1px solid var(--vscode-panel-border);
            display: flex;
            gap: 10px;
        }

        #chatInput {
            flex: 1;
            min-width: 0;
            padding: 10px;
            background: var(--vscode-input-background);
            color: var(--vscode-input-foreground);
            border: 1px solid var(--vscode-input-border);
            border-radius: 4px;
            font-family: var(--vscode-font-family);
            font-size: 14px;
        }

        #chatInput:focus {
            outline: 1px solid var(--vscode-focusBorder);
        }

        button {
            padding: 10px 20px;
            background: var(--vscode-button-background);
            color: var(--vscode-button-foreground);
            border: none;
            border-radius: 4px;
            cursor: pointer;
            font-size: 14px;
        }

        button:hover {
            background: var(--vscode-button-hoverBackground);
        }

        .empty-state {
            text-align: center;
            padding: 50px 20px;
            color: var(--vscode-descriptionForeground);
        }

        .empty-state-icon {
            font-size: 48px;
            margin-bottom: 20px;
        }
        @media (max-width: 440px) {
            .chat-input-container { padding: 10px; gap: 6px; }
            button { padding: 8px 10px; }
        }
        @media (prefers-reduced-motion: reduce) {
            .typing-indicator span { animation: none; }
        }
    </style>
</head>
<body>
    <div class="chat-header">
        <h2>💬 CodeSentinel AI Assistant</h2>
        <p style="font-size: 12px; opacity: 0.8; margin-top: 5px;">Type "help" for available commands</p>
    </div>

    <div class="chat-messages" id="chatMessages">
        <div class="empty-state">
            <div class="empty-state-icon">🤖</div>
            <h3>Welcome to CodeSentinel Chat!</h3>
            <p>Ask me to review files, explain code, or get help.</p>
            <p style="margin-top: 10px; font-size: 12px;">Try: "review test.js" or "help"</p>
        </div>
        <div class="typing-indicator" id="typingIndicator">
            <span></span>
            <span></span>
            <span></span>
        </div>
    </div>

    <div class="chat-input-container">
        <input type="text" id="chatInput" aria-label="Command or question" placeholder="Type a command or question..." />
        <button onclick="sendMessage()">Send</button>
        <button onclick="clearChat()" style="background: var(--vscode-button-secondaryBackground);">Clear</button>
    </div>

    <script>
        const vscode = acquireVsCodeApi();
        const chatMessages = document.getElementById('chatMessages');
        const chatInput = document.getElementById('chatInput');
        const typingIndicator = document.getElementById('typingIndicator');

        // Handle Enter key
        chatInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                sendMessage();
            }
        });

        function sendMessage() {
            const text = chatInput.value.trim();
            if (!text) return;

            vscode.postMessage({
                command: 'sendMessage',
                text: text
            });

            chatInput.value = '';
        }

        function clearChat() {
            vscode.postMessage({ command: 'clearChat' });
        }

        // Handle messages from extension
        window.addEventListener('message', event => {
            const message = event.data;

            switch (message.command) {
                case 'addMessage':
                    addMessageToUI(message.message);
                    break;
                case 'showTyping':
                    typingIndicator.style.display = 'block';
                    scrollToBottom();
                    break;
                case 'hideTyping':
                    typingIndicator.style.display = 'none';
                    break;
                case 'chatCleared':
                    chatMessages.replaceChildren(typingIndicator);
                    typingIndicator.style.display = 'none';
                    break;
                case 'restoreHistory':
                    chatMessages.replaceChildren(typingIndicator);
                    message.messages.forEach(addMessageToUI);
                    break;
            }
        });

        vscode.postMessage({ command: 'webviewLoaded' });

        function addMessageToUI(message) {
            // Remove empty state if exists
            const emptyState = document.querySelector('.empty-state');
            if (emptyState) emptyState.remove();

            const messageDiv = document.createElement('div');
            messageDiv.className = \`message \${message.role}\`;
            messageDiv.textContent = message.content;

            chatMessages.insertBefore(messageDiv, typingIndicator);
            scrollToBottom();
        }

        function scrollToBottom() {
            chatMessages.scrollTop = chatMessages.scrollHeight;
        }
    </script>
</body>
</html>`;
  }
}

// Export singleton
const chatPanelManager = new ChatPanelManager();
module.exports = { chatPanelManager };
