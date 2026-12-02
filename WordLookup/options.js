const form = document.getElementById("settings-form");
const dictionaryInput = document.getElementById("dictionary-key");
const thesaurusInput = document.getElementById("thesaurus-key");
const status = document.getElementById("status");
const clearButton = document.getElementById("clear-button");

async function loadSettings() {
  const values = await chrome.storage.local.get([
    "dictionaryApiKey",
    "thesaurusApiKey"
  ]);

  dictionaryInput.value = values.dictionaryApiKey || "";
  thesaurusInput.value = values.thesaurusApiKey || "";
}

form.addEventListener("submit", async event => {
  event.preventDefault();

  const dictionaryApiKey = dictionaryInput.value.trim();
  const thesaurusApiKey = thesaurusInput.value.trim();

  if (!dictionaryApiKey) {
    status.textContent = "A Dictionary API key is required.";
    return;
  }

  await chrome.storage.local.set({
    dictionaryApiKey,
    thesaurusApiKey
  });

  status.textContent = "Settings saved in this browser.";
});

clearButton.addEventListener("click", async () => {
  await chrome.storage.local.remove([
    "dictionaryApiKey",
    "thesaurusApiKey"
  ]);

  dictionaryInput.value = "";
  thesaurusInput.value = "";
  status.textContent = "Saved API keys cleared.";
});

loadSettings().catch(() => {
  status.textContent = "Could not load settings. Reload this page and try again.";
});
