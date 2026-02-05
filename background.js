const sleep = (ms) => new Promise(r => setTimeout(r, ms));

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "START_FROM_STORAGE") {
    chrome.storage.local.set({ activeTabId: request.tabId }, () => {
      chrome.alarms.create("pulse", { periodInMinutes: 1 });
      processNext();
    });
  }
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "pulse") console.log("💓 Background worker active.");
});

async function processNext() {
  const data = await chrome.storage.local.get(["fullTask", "currentIndex", "chatLogs", "activeTabId"]);
  
  if (!data.fullTask || data.currentIndex >= data.fullTask.length) {
    console.log("🏁 Sequence Complete.");
    await downloadLogs("final_dataset.json");
    chrome.alarms.clear("pulse");
    return;
  }

  const entry = data.fullTask[data.currentIndex];
  console.log(`📡 Processing [${data.currentIndex + 1}/${data.fullTask.length}]`);

  try {
    await chrome.scripting.executeScript({
      target: { tabId: data.activeTabId },
      func: (txt) => {
        const area = document.querySelector('#prompt-textarea');
        if (!area) return;
        area.focus();
        document.execCommand('selectAll', false, null);
        document.execCommand('delete', false, null);
        document.execCommand('insertText', false, txt);
        area.dispatchEvent(new Event('input', { bubbles: true }));
        setTimeout(() => {
          (document.querySelector('button[data-testid="send-button"]') || 
           document.querySelector('button[aria-label="Send prompt"]'))?.click();
        }, 800);
      },
      args: [entry.query]
    });

    await waitForFinish(data.activeTabId);
    await sleep(3000); 

    const [{result: aiResponse}] = await chrome.scripting.executeScript({
      target: { tabId: data.activeTabId },
      func: () => {
        const res = document.querySelectorAll('[data-message-author-role="assistant"]');
        return res.length > 0 ? res[res.length - 1].innerText.trim() : "No response";
      }
    });

    // Directly update storage to prevent memory overflow in the background script
    const updatedLogs = data.chatLogs || [];
    updatedLogs.push({ ...entry, ai_generated_output: aiResponse });
    
    await chrome.storage.local.set({ 
      chatLogs: updatedLogs, 
      currentIndex: data.currentIndex + 1 
    });

    // Intermediate saves for large data sets
    if ((data.currentIndex + 1) % 25 === 0) {
      await downloadLogs(`checkpoint_${data.currentIndex + 1}.json`);
    }

    await sleep(10000); // Cooldown for ChatGPT rate limiting
    processNext(); 

  } catch (err) {
    console.error("⚠️ Error detected. Retrying in 30s...", err);
    await sleep(30000);
    processNext();
  }
}

async function waitForFinish(tabId) {
  return new Promise(res => {
    const itv = setInterval(async () => {
      try {
        const [{result}] = await chrome.scripting.executeScript({
          target: { tabId },
          func: () => !document.querySelector('button[aria-label="Stop generating"]') && 
                       !!document.querySelector('button[data-testid="send-button"]')
        });
        if (result) { clearInterval(itv); res(); }
      } catch (e) { /* Tab might be refreshing */ }
    }, 3000);
  });
}

async function downloadLogs(filename) {
  const { chatLogs } = await chrome.storage.local.get("chatLogs");
  const jsonString = JSON.stringify(chatLogs, null, 2);
  
  // Use a Blob and a Data URL for large JSON files
  const bytes = new TextEncoder().encode(jsonString);
  const binString = Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");
  const base64 = btoa(binString);
  
  chrome.downloads.download({
    url: 'data:application/json;base64,' + base64,
    filename: filename
  });
}