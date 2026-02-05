document.addEventListener('DOMContentLoaded', () => {
  const btn = document.getElementById('btn');
  const fileInput = document.getElementById('fileInput');

  if (btn && fileInput) {
    btn.onclick = () => fileInput.click();

    fileInput.onchange = (e) => {
      const file = e.target.files[0];
      if (!file) return;

      const reader = new FileReader();
      reader.onload = async (ev) => {
        try {
          const data = JSON.parse(ev.target.result);
          
          // Save to storage FIRST to avoid message-size limits
          await chrome.storage.local.set({ 
            fullTask: data, 
            currentIndex: 0, 
            chatLogs: [] 
          });

          chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
            if (!tab) return alert("Please stay on the ChatGPT tab.");
            
            // Send a tiny signal to start, not the whole file
            chrome.runtime.sendMessage({ action: "START_FROM_STORAGE", tabId: tab.id });
            window.close();
          });
        } catch (err) {
          alert("JSON Error: " + err.message);
        }
      };
      reader.readAsText(file);
    };
  }
});