// ======================================================
// WORDLOOKUP 2.0
// Background Service Worker
// Dictionary: Merriam-Webster Collegiate
// Thesaurus: Merriam-Webster Collegiate Thesaurus
// ======================================================


// ------------------------------------------------------
// 1. API CONFIGURATION
// ------------------------------------------------------

const CONFIG = {
  DICTIONARY_URL:
    "https://www.dictionaryapi.com/api/v3/references/collegiate/json/",

  THESAURUS_URL:
    "https://www.dictionaryapi.com/api/v3/references/thesaurus/json/",

  CACHE_DURATION: 30 * 60 * 1000,

  REQUEST_TIMEOUT: 10000
};

// API credentials are supplied by each user through the extension options page.
// Never hardcode personal API keys in source code or commit them to Git.

async function getApiKeys() {
    const stored = await chrome.storage.local.get([
        "dictionaryApiKey",
        "thesaurusApiKey"
    ]);

    return {
        dictionaryKey: (stored.dictionaryApiKey || "").trim(),
        thesaurusKey: (stored.thesaurusApiKey || "").trim()
    };
}



// ------------------------------------------------------
// 2. CACHE
// ------------------------------------------------------

const cache = new Map();

function getCached(key) {
  const item = cache.get(key);

  if (!item) return null;

  if (Date.now() - item.time > CONFIG.CACHE_DURATION) {
    cache.delete(key);
    return null;
  }

  return item.data;
}

function setCached(key, data) {
  cache.set(key, {
    data,
    time: Date.now()
  });

  // Prevent unlimited memory growth.
  if (cache.size > 300) {
    const oldestKey = cache.keys().next().value;
    cache.delete(oldestKey);
  }
}


// ------------------------------------------------------
// 3. INPUT VALIDATION
// ------------------------------------------------------

function normalizeWord(word) {
  if (typeof word !== "string") return null;

  const normalized = word
    .trim()
    .replace(/[’‘]/g, "'")
    .replace(/[‐‑‒–—]/g, "-");

  if (
    normalized.length < 1 ||
    normalized.length > 64 ||
    !/^[a-zA-Z]+(?:['-][a-zA-Z]+)*$/.test(normalized)
  ) {
    return null;
  }

  return normalized.toLowerCase();
}


// ------------------------------------------------------
// 4. FETCH JSON WITH TIMEOUT
// ------------------------------------------------------

async function fetchJSON(url) {
  const controller = new AbortController();

  const timeout = setTimeout(
    () => controller.abort(),
    CONFIG.REQUEST_TIMEOUT
  );

  try {
    const response = await fetch(url, {
      method: "GET",
      signal: controller.signal,
      headers: {
        Accept: "application/json"
      }
    });

    if (!response.ok) {
      if (response.status === 403) {
        throw new Error(
          "Invalid API key or incorrect API product."
        );
      }

      if (response.status === 429) {
        throw new Error(
          "Dictionary request limit reached."
        );
      }

      throw new Error(
        `Dictionary service error (${response.status}).`
      );
    }

    return await response.json();

  } catch (error) {

    if (error.name === "AbortError") {
      throw new Error("Dictionary request timed out.");
    }

    throw error;

  } finally {
    clearTimeout(timeout);
  }
}


// ------------------------------------------------------
// 5. MERRIAM-WEBSTER AUDIO URL
// ------------------------------------------------------

function getAudioURL(filename) {
  if (!filename) return null;

  let subdirectory;

  if (filename.startsWith("bix")) {
    subdirectory = "bix";
  } else if (filename.startsWith("gg")) {
    subdirectory = "gg";
  } else if (/^[^a-zA-Z]/.test(filename)) {
    subdirectory = "number";
  } else {
    subdirectory = filename[0].toLowerCase();
  }

  return (
    "https://media.merriam-webster.com/audio/prons/" +
    `en/us/mp3/${subdirectory}/${filename}.mp3`
  );
}


// ------------------------------------------------------
// 6. CLEAN MERRIAM-WEBSTER FORMATTING
// ------------------------------------------------------

function cleanText(text) {
  if (typeof text !== "string") return "";

  return text
    .replace(/\{bc\}/g, ": ")
    .replace(/\{ldquo\}|\{rdquo\}/g, '"')
    .replace(/\{it\}|\{\/it\}/g, "")
    .replace(/\{wi\}|\{\/wi\}/g, "")
    .replace(/\{sx\|([^|}]+)\|[^}]*\}/g, "$1")
    .replace(/\{a_link\|([^|}]+)\|[^}]*\}/g, "$1")
    .replace(/\{d_link\|([^|}]+)\|[^}]*\}/g, "$1")
    .replace(/\{[^}]*\}/g, "")
    .replace(/\s+/g, " ")
    .trim();
}


// ------------------------------------------------------
// 7. EXTRACT DICTIONARY EXAMPLES
// ------------------------------------------------------

function extractExamples(entry) {
  const examples = new Set();

  function walk(value) {
    if (!value || typeof value !== "object") return;

    if (Array.isArray(value)) {
      if (
        value[0] === "vis" &&
        Array.isArray(value[1])
      ) {
        value[1].forEach(item => {
          if (item && item.t) {
            const example = cleanText(item.t);

            if (example) examples.add(example);
          }
        });
      }

      value.forEach(walk);
      return;
    }

    Object.values(value).forEach(walk);
  }

  walk(entry.def);
  walk(entry.suppl?.examples);

  return [...examples].slice(0, 5);
}


// ------------------------------------------------------
// 8. EXTRACT PRONUNCIATION
// ------------------------------------------------------

function extractPronunciation(entry) {
  const pronunciations = [];

  const primary = entry.hwi?.prs || [];

  const alternate = entry.hwi?.altprs?.pr
    ? [entry.hwi.altprs.pr]
    : [];

  [...primary, ...alternate].forEach(item => {

    const transcription = item.mw || item.ipa || "";

    const audio = item.sound?.audio || null;

    if (transcription || audio) {
      pronunciations.push({
        transcription,
        transcriptionType: item.ipa ? "IPA" : "MW",
        label: item.l || "",
        audioURL: getAudioURL(audio)
      });
    }

  });

  return pronunciations;
}


// ------------------------------------------------------
// 9. PARSE DICTIONARY ENTRIES
// ------------------------------------------------------

function parseDictionary(entries) {

  return entries
    .filter(entry => entry && typeof entry === "object")
    .map(entry => {

      const definitions = Array.isArray(entry.shortdef)
        ? entry.shortdef
        : [];

      return {
        word: cleanText(entry.hwi?.hw || entry.meta?.id || ""),

        partOfSpeech: entry.fl || "Other",

        definitions: definitions
          .map(cleanText)
          .filter(Boolean)
          .slice(0, 8),

        pronunciation: extractPronunciation(entry),

        examples: extractExamples(entry),

        stems: entry.meta?.stems || [],

        etymology: entry.et?.length
          ? cleanText(
              entry.et
                .filter(item => item[0] === "text")
                .map(item => item[1])
                .join(" ")
            )
          : "",

        firstKnownUse: entry.date || "",

        source: "Merriam-Webster Collegiate Dictionary"
      };

    });

}


// ------------------------------------------------------
// 10. PARSE THESAURUS ENTRIES
// ------------------------------------------------------

function parseThesaurus(entries) {

  const result = {
    synonyms: [],
    antonyms: [],
    relatedWords: [],
    nearAntonyms: []
  };

  function flatten(groups) {
    if (!Array.isArray(groups)) return [];

    return groups
      .flat(Infinity)
      .filter(item => typeof item === "string")
      .map(item => item.trim())
      .filter(Boolean);
  }

  entries.forEach(entry => {

    if (!entry || typeof entry !== "object") return;

    result.synonyms.push(...flatten(entry.syns));
    result.antonyms.push(...flatten(entry.ants));
    result.relatedWords.push(...flatten(entry.rel_list));
    result.nearAntonyms.push(...flatten(entry.near_ants));

  });

  for (const key of Object.keys(result)) {

    result[key] = [
      ...new Set(result[key].map(
        word => word.toLowerCase()
      ))
    ].slice(0, 20);

  }

  return result;
}


// ------------------------------------------------------
// 11. DICTIONARY API
// ------------------------------------------------------

async function getDictionary(word) {
  const { dictionaryKey } = await getApiKeys();

  if (!dictionaryKey) {
    throw new Error(
      "Dictionary API key missing. Open WordLookup extension settings and add your key."
    );
  }

  const url =
    CONFIG.DICTIONARY_URL +
    encodeURIComponent(word) +
    "?key=" +
    encodeURIComponent(dictionaryKey);

  const data = await fetchJSON(url);

  // Merriam-Webster returns strings for spelling suggestions.
  if (
    Array.isArray(data) &&
    data.every(item => typeof item === "string")
  ) {
    return {
      entries: [],
      suggestions: data.slice(0, 8)
    };
  }

  if (!Array.isArray(data)) {
    throw new Error("Unexpected dictionary response.");
  }

  // Keep entries belonging to the requested word.
 const matching = data.filter(entry => {

  const id = String(entry.meta?.id || "")
    .split(":")[0]
    .toLowerCase();

  const stems = (entry.meta?.stems || [])
    .map(stem => stem.toLowerCase());

  return id === word || stems.includes(word);

});

const selected = matching;


  return {
    entries: parseDictionary(selected),
    suggestions: []
  };
}


// ------------------------------------------------------
// 12. THESAURUS API
// ------------------------------------------------------

async function getThesaurus(word) {
  const { thesaurusKey } = await getApiKeys();

  if (!thesaurusKey) {
    return {
      synonyms: [],
      antonyms: [],
      relatedWords: [],
      nearAntonyms: [],
      unavailable: true
    };
  }

  try {

    const url =
      CONFIG.THESAURUS_URL +
      encodeURIComponent(word) +
      "?key=" +
      encodeURIComponent(thesaurusKey);

    const data = await fetchJSON(url);

    if (!Array.isArray(data)) {
      throw new Error("Unexpected thesaurus response.");
    }

    const matching = data.filter(entry => {
      const id = String(entry.meta?.id || "")
        .split(":")[0]
        .toLowerCase();

      return id === word.toLowerCase();
    });

    return parseThesaurus(
      matching.length ? matching : data
    );

  } catch (error) {

    // A thesaurus failure should not hide definitions.
    return {
      synonyms: [],
      antonyms: [],
      relatedWords: [],
      nearAntonyms: [],
      unavailable: true
    };

  }

}


// ------------------------------------------------------
// 13. COMPLETE LOOKUP
// ------------------------------------------------------

async function lookupWord(input) {

  const word = normalizeWord(input);

  if (!word) {
    throw new Error("Please select one valid English word.");
  }

  const cacheKey = `word:${word}`;

  const cached = getCached(cacheKey);

  if (cached) return cached;

  const dictionary = await getDictionary(word);

  if (!dictionary.entries.length) {

    return {
      success: false,
      word,
      suggestions: dictionary.suggestions,
      message: "Word not found in Merriam-Webster."
    };

  }

  // Synonyms and antonyms are fetched separately.
  const thesaurus = await getThesaurus(word);

  const result = {
    success: true,
    word,

    entries: dictionary.entries,

    thesaurus,

    suggestions: dictionary.suggestions,

    source: "Merriam-Webster"
  };

  setCached(cacheKey, result);

  return result;
}


// ------------------------------------------------------
// 14. MESSAGE HANDLER
// ------------------------------------------------------

chrome.runtime.onMessage.addListener(
  (message, sender, sendResponse) => {

    if (message?.action !== "LOOKUP_WORD") {
      return;
    }

    lookupWord(message.word)
      .then(result => {
        sendResponse(result);
      })
      .catch(error => {
        sendResponse({
          success: false,
          message: error.message
        });
      });

    return true;
  }
);