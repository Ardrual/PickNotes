// ========================================
// ChordPad - Songwriting App
// ========================================

// ----------------------------------------
// Constants
// ----------------------------------------
const CHORDS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const CHORD_REGEX = /\[([A-G][#b]?(?:m|maj|min|dim|aug|sus|add|7|9|11|13|6|5|2|4|M)*(?:\/[A-G][#b]?)?)\]/gi;
const DB_NAME = 'PickNotesDB';
const DB_VERSION = 1;
const STORE_NAME = 'songs';

// ----------------------------------------
// State
// ----------------------------------------
let db = null;
let songs = [];
let currentSong = null;
let currentLineIndex = -1; // Track which line cursor is on
let saveTimeout = null;

// ----------------------------------------
// Database (IndexedDB)
// ----------------------------------------
async function initDB() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);

        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
            db = request.result;
            resolve(db);
        };

        request.onupgradeneeded = (event) => {
            const database = event.target.result;
            if (!database.objectStoreNames.contains(STORE_NAME)) {
                const store = database.createObjectStore(STORE_NAME, { keyPath: 'id' });
                store.createIndex('updatedAt', 'updatedAt', { unique: false });
            }
        };
    });
}

async function getAllSongs() {
    return new Promise((resolve, reject) => {
        const transaction = db.transaction([STORE_NAME], 'readonly');
        const store = transaction.objectStore(STORE_NAME);
        const request = store.getAll();

        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
            const results = request.result;
            results.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
            resolve(results);
        };
    });
}

async function saveSong(song) {
    return new Promise((resolve, reject) => {
        const transaction = db.transaction([STORE_NAME], 'readwrite');
        const store = transaction.objectStore(STORE_NAME);
        const request = store.put(song);

        request.onerror = () => reject(request.error);
        request.onsuccess = () => resolve(request.result);
    });
}

async function deleteSong(id) {
    return new Promise((resolve, reject) => {
        const transaction = db.transaction([STORE_NAME], 'readwrite');
        const store = transaction.objectStore(STORE_NAME);
        const request = store.delete(id);

        request.onerror = () => reject(request.error);
        request.onsuccess = () => resolve();
    });
}

// ----------------------------------------
// Song Model
// ----------------------------------------
function createSong(title = 'Untitled Song', lyrics = '') {
    return {
        id: crypto.randomUUID(),
        title,
        lyrics, // Now stored as a single string with newlines
        capo: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
    };
}

// Migration helper for old songs with array lyrics
function migrateSong(song) {
    if (Array.isArray(song.lyrics)) {
        song.lyrics = song.lyrics.join('\n');
    }
    return song;
}

// ----------------------------------------
// Chord Utilities
// ----------------------------------------
function transposeChord(chord, semitones) {
    const match = chord.match(/^([A-G])([#b])?(.*)$/i);
    if (!match) return chord;

    let [, root, accidental, suffix] = match;
    root = root.toUpperCase();

    let index = CHORDS.indexOf(root);
    if (index === -1) return chord;

    if (accidental === '#') index++;
    if (accidental === 'b') index--;

    index = ((index + semitones) % 12 + 12) % 12;

    return CHORDS[index] + (suffix || '');
}

function transposeText(text, semitones) {
    return text.replace(CHORD_REGEX, (match, chord) => {
        return '[' + transposeChord(chord, semitones) + ']';
    });
}

function extractChordsWithPositions(line) {
    const chords = [];
    let textPosition = 0;
    let plainText = '';
    let lastIndex = 0;

    const regex = new RegExp(CHORD_REGEX.source, 'gi');
    let match;

    while ((match = regex.exec(line)) !== null) {
        plainText += line.slice(lastIndex, match.index);
        textPosition = plainText.length;

        chords.push({
            chord: match[1],
            position: textPosition
        });

        lastIndex = match.index + match[0].length;
    }

    plainText += line.slice(lastIndex);

    return { chords, plainText };
}

function renderChordLine(line) {
    const { chords } = extractChordsWithPositions(line);

    if (chords.length === 0) return '';

    let chordLine = '';
    let currentPos = 0;

    for (const { chord, position } of chords) {
        while (currentPos < position) {
            chordLine += ' ';
            currentPos++;
        }
        chordLine += chord;
        currentPos += chord.length;
    }

    return chordLine;
}

function getPlainLyrics(line) {
    return line.replace(CHORD_REGEX, '');
}

function getCapoAdjustedChords(line, capo) {
    if (capo === 0) return line;
    return transposeText(line, capo);
}

// ----------------------------------------
// Cursor Position Utilities
// ----------------------------------------
function getLineIndexFromCursor(textarea) {
    const text = textarea.value;
    const cursorPos = textarea.selectionStart;

    // Count newlines before cursor
    const textBeforeCursor = text.substring(0, cursorPos);
    return textBeforeCursor.split('\n').length - 1;
}

// ----------------------------------------
// UI Rendering
// ----------------------------------------
function renderSongList() {
    const songList = document.getElementById('songList');
    songList.innerHTML = '';

    for (const song of songs) {
        const item = document.createElement('div');
        item.className = 'song-item' + (currentSong?.id === song.id ? ' active' : '');
        item.innerHTML = `
            <div class="song-item-title">${escapeHtml(song.title) || 'Untitled Song'}</div>
            <div class="song-item-date">${formatDate(song.updatedAt)}</div>
        `;
        item.addEventListener('click', () => selectSong(song.id));
        songList.appendChild(item);
    }
}

function renderEditor() {
    const editor = document.getElementById('editor');
    const emptyState = document.getElementById('emptyState');

    if (!currentSong) {
        editor.style.display = 'none';
        emptyState.style.display = 'flex';
        return;
    }

    editor.style.display = 'flex';
    emptyState.style.display = 'none';

    document.getElementById('songTitle').value = currentSong.title;
    document.getElementById('capoSelect').value = currentSong.capo;

    renderLyricsEditor();
}

function renderLyricsEditor() {
    const displayLayer = document.getElementById('lyricsDisplay');
    const capo = currentSong.capo;
    const lines = currentSong.lyrics.split('\n');

    // Build the display with chords above
    let displayHTML = '';

    lines.forEach((line, index) => {
        const displayLine = capo > 0 ? getCapoAdjustedChords(line, capo) : line;
        const chordLine = renderChordLine(displayLine);
        const plainText = getPlainLyrics(displayLine);
        const isCurrentLine = index === currentLineIndex;

        // If current line, show the raw notation (what user is typing)
        // Otherwise show chords above + plain lyrics below
        if (isCurrentLine) {
            displayHTML += `
                <div class="lyrics-line editing" data-index="${index}">
                    <div class="chord-line">&nbsp;</div>
                    <div class="lyrics-text current">${escapeHtml(line) || '&nbsp;'}</div>
                </div>
            `;
        } else {
            displayHTML += `
                <div class="lyrics-line" data-index="${index}">
                    <div class="chord-line">${escapeHtml(chordLine) || '&nbsp;'}</div>
                    <div class="lyrics-text">${escapeHtml(plainText) || '&nbsp;'}</div>
                </div>
            `;
        }
    });

    // Always have at least one empty line placeholder when empty
    if (lines.length === 0 || (lines.length === 1 && lines[0] === '')) {
        displayHTML = `
            <div class="lyrics-line editing" data-index="0">
                <div class="chord-line">&nbsp;</div>
                <div class="lyrics-text current">&nbsp;</div>
            </div>
        `;
    }

    displayLayer.innerHTML = displayHTML;

    // Update textarea value if needed
    const textarea = document.getElementById('lyricsTextarea');
    if (textarea.value !== currentSong.lyrics) {
        const cursorPos = textarea.selectionStart;
        textarea.value = currentSong.lyrics;
        textarea.selectionStart = textarea.selectionEnd = cursorPos;
    }
}

function syncDisplay() {
    const textarea = document.getElementById('lyricsTextarea');
    currentSong.lyrics = textarea.value;
    currentLineIndex = getLineIndexFromCursor(textarea);
    renderLyricsEditor();
    debouncedSave();
}

function debouncedSave() {
    if (saveTimeout) clearTimeout(saveTimeout);
    saveTimeout = setTimeout(() => {
        saveCurrentSong();
    }, 1000);
}

// ----------------------------------------
// Song Operations
// ----------------------------------------
async function selectSong(id) {
    const song = songs.find(s => s.id === id);
    if (song) {
        currentSong = migrateSong(song);
        currentLineIndex = -1;
        renderSongList();
        renderEditor();
        closeMobileMenu();
    }
}

async function createNewSong() {
    const song = createSong();
    await saveSong(song);
    songs.unshift(song);
    currentSong = song;
    currentLineIndex = 0;
    renderSongList();
    renderEditor();

    // Focus the textarea
    setTimeout(() => {
        document.getElementById('lyricsTextarea').focus();
    }, 50);
    closeMobileMenu();
}

async function saveCurrentSong() {
    if (!currentSong) return;
    currentSong.updatedAt = new Date().toISOString();
    await saveSong(currentSong);

    const idx = songs.findIndex(s => s.id === currentSong.id);
    if (idx !== -1) {
        songs[idx] = currentSong;
    }

    renderSongList();
}

async function deleteCurrentSong() {
    if (!currentSong) return;
    if (!confirm('Delete this song? This cannot be undone.')) return;

    await deleteSong(currentSong.id);
    songs = songs.filter(s => s.id !== currentSong.id);
    currentSong = songs[0] ? migrateSong(songs[0]) : null;
    currentLineIndex = -1;
    renderSongList();
    renderEditor();
}

// ----------------------------------------
// Transpose & Capo
// ----------------------------------------
function handleTranspose(semitones) {
    if (!currentSong) return;

    const textarea = document.getElementById('lyricsTextarea');
    const cursorPos = textarea.selectionStart;

    currentSong.lyrics = transposeText(currentSong.lyrics, semitones);
    textarea.value = currentSong.lyrics;
    textarea.selectionStart = textarea.selectionEnd = cursorPos;

    renderLyricsEditor();
    saveCurrentSong();
}

function handleCapoChange(capo) {
    if (!currentSong) return;
    currentSong.capo = parseInt(capo) || 0;
    saveCurrentSong();
    renderLyricsEditor();
}

// ----------------------------------------
// Import/Export
// ----------------------------------------
function exportSongs() {
    const data = {
        version: 1,
        exportedAt: new Date().toISOString(),
        songs: songs
    };

    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `picknotes-songs-${formatDateFilename(new Date())}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

function importSongs() {
    document.getElementById('fileInput').click();
}

async function handleFileImport(event) {
    const file = event.target.files[0];
    if (!file) return;

    try {
        const text = await file.text();
        const data = JSON.parse(text);

        if (!data.songs || !Array.isArray(data.songs)) {
            throw new Error('Invalid file format');
        }

        let imported = 0;
        for (const song of data.songs) {
            const existing = songs.find(s => s.id === song.id);
            if (!existing) {
                const migratedSong = migrateSong(song);
                await saveSong(migratedSong);
                songs.push(migratedSong);
                imported++;
            }
        }

        songs.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));

        renderSongList();
        alert(`Imported ${imported} new song(s).`);
    } catch (error) {
        console.error('Import error:', error);
        alert('Failed to import file. Please check the file format.');
    }

    event.target.value = '';
}

// ----------------------------------------
// Mobile Menu
// ----------------------------------------
function toggleMobileMenu() {
    const sidebar = document.getElementById('sidebar');
    const overlay = document.querySelector('.sidebar-overlay');
    const menuToggle = document.getElementById('menuToggle');

    sidebar.classList.toggle('open');
    menuToggle.classList.toggle('hidden');

    if (!overlay) {
        const newOverlay = document.createElement('div');
        newOverlay.className = 'sidebar-overlay';
        newOverlay.addEventListener('click', closeMobileMenu);
        document.body.appendChild(newOverlay);
        setTimeout(() => newOverlay.classList.add('active'), 10);
    } else {
        overlay.classList.toggle('active');
    }
}

function closeMobileMenu() {
    const sidebar = document.getElementById('sidebar');
    const overlay = document.querySelector('.sidebar-overlay');
    const menuToggle = document.getElementById('menuToggle');

    sidebar.classList.remove('open');
    menuToggle.classList.remove('hidden');
    if (overlay) overlay.classList.remove('active');
}

// ----------------------------------------
// Utility Functions
// ----------------------------------------
function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function formatDate(isoString) {
    const date = new Date(isoString);
    const now = new Date();
    const diff = now - date;

    if (diff < 60000) return 'Just now';
    if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
    if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
    if (diff < 604800000) return `${Math.floor(diff / 86400000)}d ago`;

    return date.toLocaleDateString();
}

function formatDateFilename(date) {
    return date.toISOString().split('T')[0];
}

// ----------------------------------------
// Event Listeners
// ----------------------------------------
function setupEventListeners() {
    // New song buttons
    document.getElementById('newSongBtn').addEventListener('click', createNewSong);
    document.getElementById('emptyNewSongBtn').addEventListener('click', createNewSong);

    // Song title
    document.getElementById('songTitle').addEventListener('input', (e) => {
        if (currentSong) {
            currentSong.title = e.target.value;
            debouncedSave();
        }
    });

    // Lyrics textarea events
    const textarea = document.getElementById('lyricsTextarea');

    textarea.addEventListener('input', syncDisplay);
    textarea.addEventListener('keyup', syncDisplay);
    textarea.addEventListener('click', syncDisplay);
    textarea.addEventListener('focus', () => {
        currentLineIndex = getLineIndexFromCursor(textarea);
        renderLyricsEditor();
    });
    textarea.addEventListener('blur', () => {
        currentLineIndex = -1;
        renderLyricsEditor();
        saveCurrentSong();
    });

    // Capo
    document.getElementById('capoSelect').addEventListener('change', (e) => {
        handleCapoChange(e.target.value);
    });

    // Transpose
    document.getElementById('transposeUp').addEventListener('click', () => handleTranspose(1));
    document.getElementById('transposeDown').addEventListener('click', () => handleTranspose(-1));

    // Delete
    document.getElementById('deleteSongBtn').addEventListener('click', deleteCurrentSong);

    // Import/Export
    document.getElementById('exportBtn').addEventListener('click', exportSongs);
    document.getElementById('importBtn').addEventListener('click', importSongs);
    document.getElementById('fileInput').addEventListener('change', handleFileImport);

    // Mobile menu
    document.getElementById('menuToggle').addEventListener('click', toggleMobileMenu);

    // Auto-save on visibility change
    document.addEventListener('visibilitychange', () => {
        if (document.hidden && currentSong) {
            saveCurrentSong();
        }
    });
}

// ----------------------------------------
// Service Worker Registration
// ----------------------------------------
async function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
        try {
            await navigator.serviceWorker.register('sw.js');
            console.log('Service Worker registered');
        } catch (error) {
            console.log('Service Worker registration failed:', error);
        }
    }
}

// ----------------------------------------
// Initialize
// ----------------------------------------
async function init() {
    try {
        await initDB();
        songs = await getAllSongs();

        // Migrate any old songs
        songs = songs.map(migrateSong);

        renderSongList();
        renderEditor();
        setupEventListeners();
        registerServiceWorker();

        console.log('PickNotes initialized');
    } catch (error) {
        console.error('Failed to initialize:', error);
        alert('Failed to initialize the app. Please refresh the page.');
    }
}

// Start the app
document.addEventListener('DOMContentLoaded', init);
