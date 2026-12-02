// ======================================================
// WORDLOOKUP 2.0 - CONTENT SCRIPT
// ======================================================

(() => {
  "use strict";

  if (window.__wordLookupV2) return;
  window.__wordLookupV2 = true;

  const HOST_ID = "wordlookup-host";

  let host = null;
  let shadow = null;
  let currentWord = "";
  let originalSelection = "";
  let requestNumber = 0;
  let dismissTimer = null;
  let currentAudio = null;

  const WORD_REGEX =
    /^[a-zA-Z]+(?:['’\-][a-zA-Z]+)*$/;


  // ----------------------------------------------------
  // 1. UTILITIES
  // ----------------------------------------------------

  function normalizeWord(word) {
    return word
      .trim()
      .replace(/[’‘]/g, "'")
      .replace(/[‐‑‒–—]/g, "-")
      .toLowerCase();
  }

  function createElement(tag, className, text) {
    const element = document.createElement(tag);

    if (className) element.className = className;

    if (text !== undefined) {
      element.textContent = text;
    }

    return element;
  }

  function createButton(text, className, callback) {
    const button = createElement(
      "button",
      className,
      text
    );

    button.type = "button";

    button.addEventListener("click", callback);

    return button;
  }

  function iconSVG(type) {

    const paths = {
      speaker: `
        <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>
        <path d="M15.5 8.5a5 5 0 0 1 0 7"/>
        <path d="M19 5a10 10 0 0 1 0 14"/>
      `,
      close: `
        <path d="M18 6 6 18"/>
        <path d="m6 6 12 12"/>
      `
    };

    const svg = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "svg"
    );

    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");

    // These SVG fragments are static extension-owned markup.
    svg.innerHTML = paths[type] || "";

    return svg;
  }


  // ----------------------------------------------------
  // 2. CREATE SHADOW DOM
  // ----------------------------------------------------

  function createPopup() {

    if (host) return;

    host = document.createElement("div");
    host.id = HOST_ID;

    shadow = host.attachShadow({
      mode: "closed"
    });

    const stylesheet = document.createElement("link");

    stylesheet.rel = "stylesheet";
    stylesheet.href = chrome.runtime.getURL("content.css");

    shadow.appendChild(stylesheet);

    const popup = createElement("section", "wl-popup");

    popup.setAttribute("role", "dialog");
    popup.setAttribute("aria-label", "English dictionary");

    // Header
    const header = createElement("header", "wl-header");

    const heading = createElement("div", "wl-heading");

    const word = createElement("div", "wl-word");
    word.id = "wl-word";

    const phonetic = createElement("div", "wl-phonetic");
    phonetic.id = "wl-phonetic";

    heading.append(word, phonetic);

    const actions = createElement("div", "wl-actions");

    const speaker = createButton(
      "",
      "wl-icon-button",
      () => playPronunciation("us")
    );

    speaker.id = "wl-speaker";
    speaker.setAttribute("aria-label", "Play American pronunciation");
    speaker.appendChild(iconSVG("speaker"));

    const close = createButton(
      "",
      "wl-icon-button wl-close",
      dismissPopup
    );

    close.setAttribute("aria-label", "Close dictionary");
    close.appendChild(iconSVG("close"));

    actions.append(speaker, close);
    header.append(heading, actions);

    // Pronunciation controls
    const pronunciation = createElement(
      "div",
      "wl-pronunciation"
    );

    const usButton = createButton(
      "US pronunciation",
      "wl-accent-button active",
      () => playPronunciation("us")
    );

    const ukButton = createButton(
      "UK pronunciation",
      "wl-accent-button",
      () => playPronunciation("uk")
    );

    usButton.id = "wl-us";
    ukButton.id = "wl-uk";

    pronunciation.append(usButton, ukButton);

    // Content
    const content = createElement("div", "wl-content");
    content.id = "wl-content";

    // Footer
    const footer = createElement("footer", "wl-footer");

    const brand = createElement(
      "span",
      "",
      "Merriam-Webster®"
    );

    const status = createElement(
      "span",
      "",
      "English Dictionary"
    );

    footer.append(brand, status);

    popup.append(
      header,
      pronunciation,
      content,
      footer
    );

    shadow.appendChild(popup);

    document.documentElement.appendChild(host);
  }


  // ----------------------------------------------------
  // 3. SELECTED WORD
  // ----------------------------------------------------

  function getSelectedWord() {

    const selection = window.getSelection();

    if (!selection || selection.isCollapsed) {
      return "";
    }

    const word = selection.toString().trim();

    if (!WORD_REGEX.test(word)) {
      return "";
    }

    return word.replace(/[’‘]/g, "'");
  }


  // ----------------------------------------------------
  // 4. POSITION POPUP
  // ----------------------------------------------------

  function positionPopup() {

    if (!host || !shadow) return;

    const selection = window.getSelection();

    if (!selection || selection.rangeCount === 0) return;

    const rect = selection
      .getRangeAt(0)
      .getBoundingClientRect();

    const popup = shadow.querySelector(".wl-popup");

    if (!rect.width && !rect.height) return;

    const margin = 12;
    const gap = 12;

    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;

    const popupRect = popup.getBoundingClientRect();

    let left =
      rect.left + rect.width / 2 - popupRect.width / 2;

    left = Math.max(
      margin,
      Math.min(
        left,
        viewportWidth - popupRect.width - margin
      )
    );

    let top = rect.bottom + gap;

    if (
      top + popupRect.height >
      viewportHeight - margin
    ) {
      top = rect.top - popupRect.height - gap;
    }

    top = Math.max(margin, top);

    popup.style.left = `${left}px`;
    popup.style.top = `${top}px`;
  }


  // ----------------------------------------------------
  // 5. LOADING STATE
  // ----------------------------------------------------

  function showLoading(word) {

    const content = shadow.getElementById("wl-content");

    content.replaceChildren();

    const loader = createElement("div", "wl-loading");

    const spinner = createElement("span", "wl-spinner");

    const message = createElement(
      "span",
      "",
      `Looking up "${word}"...`
    );

    loader.append(spinner, message);

    content.appendChild(loader);

    shadow.getElementById("wl-word").textContent = word;

    shadow.getElementById("wl-phonetic").textContent = "";

    positionPopup();
  }


  // ----------------------------------------------------
  // 6. API REQUEST
  // ----------------------------------------------------

  async function lookupWord(word) {

    const id = ++requestNumber;

    currentWord = word;
    originalSelection = normalizeWord(word);

    stopAudio();

    createPopup();

    const popup = shadow.querySelector(".wl-popup");

    popup.classList.add("visible");

    showLoading(word);

    try {

      const result = await chrome.runtime.sendMessage({
        action: "LOOKUP_WORD",
        word
      });

      if (id !== requestNumber) return;

      if (!result) {
        showError("No response from dictionary service.");
        return;
      }

      if (!result.success) {

        if (result.suggestions?.length) {
          displaySuggestions(result.suggestions);
        } else {
          showError(result.message || "Word not found.");
        }

        return;
      }

      displayResult(result);

    } catch (error) {

      if (id !== requestNumber) return;

      showError(
        "Unable to connect to Merriam-Webster. Check your API keys and internet connection."
      );

      console.error("WordLookup:", error);
    }
  }


  // ----------------------------------------------------
  // 7. PRONUNCIATION DISPLAY
  // ----------------------------------------------------

  function displayPronunciation(entry) {

    const pronunciation = entry.pronunciation || [];

    const phonetic = shadow.getElementById("wl-phonetic");

    const first = pronunciation.find(item =>
      item.transcription
    );

    if (!first) {
      phonetic.textContent = "Pronunciation unavailable";
      return;
    }

    phonetic.textContent =
      first.transcriptionType === "IPA"
        ? `/${first.transcription}/ · IPA`
        : first.transcription;

    const speaker = shadow.getElementById("wl-speaker");

    const hasAudio = pronunciation.some(item => item.audioURL);

    // Allow browser speech synthesis even if recorded audio is missing.
    speaker.disabled = false;
    speaker.title = hasAudio
      ? "Play Merriam-Webster pronunciation"
      : "Use browser speech pronunciation";
  }


  // ----------------------------------------------------
  // 8. ACCENT PRONUNCIATION
  // ----------------------------------------------------

  function selectVoice(accent) {

    const voices = window.speechSynthesis.getVoices();

    const language = accent === "uk" ? "en-GB" : "en-US";

    return (
      voices.find(voice => voice.lang === language) ||
      voices.find(voice =>
        voice.lang.replace("_", "-").toLowerCase() ===
        language.toLowerCase()
      ) ||
      voices.find(voice =>
        voice.lang.toLowerCase().startsWith(
          accent === "uk" ? "en-gb" : "en-us"
        )
      ) ||
      voices.find(voice =>
        voice.lang.toLowerCase().startsWith("en")
      ) ||
      null
    );
  }


  function playPronunciation(accent) {

    if (!currentWord) return;

    stopAudio();

    shadow.getElementById("wl-us")
      .classList.toggle("active", accent === "us");

    shadow.getElementById("wl-uk")
      .classList.toggle("active", accent === "uk");

    const entry = window.__wordLookupEntry;

    const pronunciation = entry?.pronunciation || [];

    // Merriam-Webster provides US audio.
    if (accent === "us") {

      const audioItem = pronunciation.find(
        item => item.audioURL
      );

      if (audioItem) {

        currentAudio = new Audio(audioItem.audioURL);

        currentAudio.play().catch(() => {
          speakWord("us");
        });

        return;
      }
    }

    // British pronunciation uses the browser's en-GB voice.
    // It is synthesized, not Merriam-Webster recorded audio.
    speakWord(accent);
  }


  function speakWord(accent) {

    if (!("speechSynthesis" in window)) return;

    const utterance = new SpeechSynthesisUtterance(
      currentWord
    );

    utterance.lang = accent === "uk" ? "en-GB" : "en-US";

    utterance.rate = 0.85;
    utterance.pitch = 1;

    const voice = selectVoice(accent);

    if (voice) {
      utterance.voice = voice;
    }

    window.speechSynthesis.cancel();

    window.speechSynthesis.speak(utterance);
  }


  function stopAudio() {

    if (currentAudio) {
      currentAudio.pause();
      currentAudio.currentTime = 0;
      currentAudio = null;
    }

    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }


  // ----------------------------------------------------
  // 9. DEFINITION SECTION
  // ----------------------------------------------------

  function createSection(title) {

    const section = createElement("section", "wl-section");

    const heading = createElement(
      "h3",
      "wl-section-title",
      title
    );

    section.appendChild(heading);

    return section;
  }


  function displayDefinitions(entries) {

    const section = createSection("Definitions");

    entries.forEach((entry, index) => {

      const group = createElement("div", "wl-entry");

      const pos = createElement(
        "span",
        "wl-pos",
        entry.partOfSpeech
      );

      group.appendChild(pos);

      entry.definitions.forEach((definition, i) => {

        const item = createElement(
          "div",
          "wl-definition-item"
        );

        const number = createElement(
          "span",
          "wl-definition-number",
          `${i + 1}.`
        );

        const text = createElement(
          "span",
          "wl-definition-text",
          definition
        );

        item.append(number, text);

        group.appendChild(item);
      });

      if (index < entries.length - 1) {
        group.classList.add("wl-entry-separated");
      }

      section.appendChild(group);

    });

    return section;
  }


  // ----------------------------------------------------
  // 10. EXAMPLE SENTENCES
  // ----------------------------------------------------

  function displayExamples(entries) {

    const examples = [
      ...new Set(
        entries.flatMap(entry => entry.examples || [])
      )
    ].slice(0, 5);

    if (!examples.length) return null;

    const section = createSection("Examples");

    examples.forEach(example => {

      const item = createElement(
        "div",
        "wl-example",
        `“${example}”`
      );

      section.appendChild(item);
    });

    return section;
  }


  // ----------------------------------------------------
  // 11. SYNONYMS AND ANTONYMS
  // ----------------------------------------------------

  function displayWordGroup(title, words, className) {

    if (!words?.length) return null;

    const section = createSection(title);

    const list = createElement("div", "wl-word-list");

    words.forEach(word => {

      const button = createButton(
        word,
        `wl-word-chip ${className}`,
        () => lookupWord(word)
      );

      button.title = `Look up ${word}`;

      list.appendChild(button);
    });

    section.appendChild(list);

    return section;
  }


  // ----------------------------------------------------
  // 12. SPELLING SUGGESTIONS
  // ----------------------------------------------------

  function displaySuggestions(suggestions) {

    const content = shadow.getElementById("wl-content");

    content.replaceChildren();

    const section = createSection("Did you mean?");

    const description = createElement(
      "p",
      "wl-description",
      "We couldn't find an exact dictionary entry. Try one of these words:"
    );

    section.appendChild(description);

    const list = createElement("div", "wl-word-list");

    suggestions.forEach(word => {

      const button = createButton(
        word,
        "wl-word-chip wl-suggestion",
        () => lookupWord(word)
      );

      list.appendChild(button);
    });

    section.appendChild(list);
    content.appendChild(section);

    positionPopup();
  }


  // ----------------------------------------------------
  // 13. COMPLETE RESULT RENDERING
  // ----------------------------------------------------

  function displayResult(result) {

    const content = shadow.getElementById("wl-content");

    content.replaceChildren();

    const entries = result.entries || [];

    if (!entries.length) {
      showError("No definitions were returned.");
      return;
    }

    // Save current entry for pronunciation.
    window.__wordLookupEntry = entries[0];

    displayPronunciation(entries[0]);

    const definitions = displayDefinitions(entries);

    content.appendChild(definitions);

    const examples = displayExamples(entries);

    if (examples) {
      content.appendChild(examples);
    }

    const thesaurus = result.thesaurus || {};

    const synonyms = displayWordGroup(
      "Synonyms",
      thesaurus.synonyms,
      "wl-synonym"
    );

    const antonyms = displayWordGroup(
      "Antonyms",
      thesaurus.antonyms,
      "wl-antonym"
    );

    const related = displayWordGroup(
      "Related words",
      thesaurus.relatedWords,
      "wl-related"
    );

    const nearAntonyms = displayWordGroup(
      "Near antonyms",
      thesaurus.nearAntonyms,
      "wl-related"
    );

    [
      synonyms,
      antonyms,
      related,
      nearAntonyms
    ].forEach(section => {

      if (section) content.appendChild(section);

    });

    if (thesaurus.unavailable) {

      const note = createElement(
        "p",
        "wl-note",
        "Synonyms and antonyms are temporarily unavailable."
      );

      content.appendChild(note);
    }

    // Etymology and historical information.
    const etymology = entries.find(
      entry => entry.etymology
    );

    if (etymology) {

      const section = createSection("Word origin");

      section.appendChild(
        createElement(
          "p",
          "wl-description",
          etymology.etymology
        )
      );

      content.appendChild(section);
    }

    positionPopup();
  }


  // ----------------------------------------------------
  // 14. ERROR DISPLAY
  // ----------------------------------------------------

  function showError(message) {

    const content = shadow.getElementById("wl-content");

    content.replaceChildren();

    content.appendChild(
      createElement("div", "wl-error", message)
    );

    positionPopup();
  }


  // ----------------------------------------------------
  // 15. DISMISS POPUP
  // ----------------------------------------------------

  function dismissPopup() {

    if (!host) return;

    requestNumber++;

    currentWord = "";
    originalSelection = "";

    stopAudio();

    const popup = shadow.querySelector(".wl-popup");

    popup.classList.remove("visible");
  }


  // ----------------------------------------------------
  // 16. DOUBLE-CLICK DETECTION
  // ----------------------------------------------------

  document.addEventListener(
    "dblclick",
    event => {

      if (event.composedPath().includes(host)) {
        return;
      }

      const word = getSelectedWord();

      if (!word) {
        dismissPopup();
        return;
      }

      lookupWord(word);

    },
    true
  );


  // ----------------------------------------------------
  // 17. DISMISS ON OUTSIDE CLICK
  // ----------------------------------------------------

  document.addEventListener(
    "pointerdown",
    event => {

      if (!host) return;

      if (event.composedPath().includes(host)) {
        return;
      }

      dismissPopup();

    },
    true
  );


  // ----------------------------------------------------
  // 18. HANDLE NEW SELECTION
  // ----------------------------------------------------

  document.addEventListener(
    "selectionchange",
    () => {

      clearTimeout(dismissTimer);

      dismissTimer = setTimeout(() => {

        if (!shadow) return;

        // Preserve popup while interacting with its controls.
        if (shadow.activeElement) return;

        const selection = window.getSelection();

        if (!selection || selection.isCollapsed) {
          dismissPopup();
          return;
        }

        const selected = normalizeWord(
          selection.toString()
        );

        if (selected !== originalSelection) {
          dismissPopup();
        }

      }, 180);

    }
  );


  // ----------------------------------------------------
  // 19. KEYBOARD SUPPORT
  // ----------------------------------------------------

  document.addEventListener("keydown", event => {

    if (event.key === "Escape") {
      dismissPopup();
    }

  });


  // ----------------------------------------------------
  // 20. SCROLL AND RESIZE
  // ----------------------------------------------------

  function reposition() {

    if (!host || !shadow) return;

    const popup = shadow.querySelector(".wl-popup");

    if (popup.classList.contains("visible")) {
      positionPopup();
    }
  }

  window.addEventListener("resize", reposition);

  window.addEventListener("scroll", reposition, true);

})();