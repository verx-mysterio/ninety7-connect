const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  clipboard,
  dialog,
  globalShortcut,
  ipcMain,
  nativeImage,
  Notification,
  shell,
} = require("electron");
const path = require("node:path");
const fs = require("node:fs");

const DEFAULT_APP_URL = "https://ninety7-connect-wbhm.vercel.app";
const CONFIG_PATH = path.join(app.getPath("userData"), "desktop-config.json");
const TRAY_CONFIG_PATH = path.join(app.getPath("home"), ".ninety7-connect", "tray.json");

app.setAppUserModelId("com.ninety7.connect");

let mainWindow = null;
let tray = null;
let isQuitting = false;
let lastWatchedClip = "";
let clipWatchTimer = null;

function readConfig() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      return JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
    }
  } catch {
    // Use defaults
  }
  return { serverUrl: DEFAULT_APP_URL, autoClipSync: false, startMinimized: false };
}

function writeConfig(next) {
  try {
    fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(next, null, 2), "utf8");
  } catch {
    // Ignore disk write failure
  }
}

function readPairingCredentials() {
  try {
    if (fs.existsSync(TRAY_CONFIG_PATH)) {
      return JSON.parse(fs.readFileSync(TRAY_CONFIG_PATH, "utf8"));
    }
  } catch {
    // Ignore
  }
  return null;
}

async function pushClipboardTextToMyDevices(text) {
  const clean = (text || "").trim();
  if (!clean) return false;
  const creds = readPairingCredentials();
  if (!creds || !creds.token || !creds.serverUrl) return false;
  try {
    const res = await fetch(`${creds.serverUrl.replace(/\/$/, "")}/api/items`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${creds.token}`,
      },
      body: JSON.stringify({ scopeType: "personal", textContent: clean }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

function updateClipboardWatcher(enabled) {
  if (clipWatchTimer) {
    clearInterval(clipWatchTimer);
    clipWatchTimer = null;
  }
  if (!enabled) return;
  lastWatchedClip = (clipboard.readText() || "").trim();
  clipWatchTimer = setInterval(async () => {
    const cur = (clipboard.readText() || "").trim();
    if (cur && cur !== lastWatchedClip) {
      lastWatchedClip = cur;
      const sent = await pushClipboardTextToMyDevices(cur);
      if (sent && Notification.isSupported()) {
        new Notification({
          title: "Ninety7 Connect · Clipboard Synced",
          body: cur.slice(0, 80),
          icon: path.join(__dirname, "resources", "icon.png"),
        }).show();
      }
    }
  }, 2200);
}

function getAppIcon() {
  const ico = path.join(__dirname, "resources", "ninety7_icon.ico");
  const png = path.join(__dirname, "resources", "icon.png");
  if (fs.existsSync(ico)) return nativeImage.createFromPath(ico);
  if (fs.existsSync(png)) return nativeImage.createFromPath(png);
  return nativeImage.createEmpty();
}

function createWindow() {
  const cfg = readConfig();
  mainWindow = new BrowserWindow({
    width: 1240,
    height: 800,
    minWidth: 920,
    minHeight: 620,
    title: "Ninety7 Connect",
    icon: getAppIcon(),
    backgroundColor: "#111b21",
    autoHideMenuBar: true,
    show: !cfg.startMinimized,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      partition: "persist:ninety7",
    },
  });

  mainWindow.loadURL(cfg.serverUrl || DEFAULT_APP_URL);

  mainWindow.webContents.on("did-fail-load", (_ev, errorCode) => {
    if (errorCode !== -3) {
      mainWindow.loadFile(path.join(__dirname, "offline.html"));
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url);
    }
    return { action: "deny" };
  });

  mainWindow.on("close", (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
}

function refreshTrayMenu() {
  if (!tray) return;
  const cfg = readConfig();
  const menu = Menu.buildFromTemplate([
    {
      label: "Open Ninety7 Connect",
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      },
    },
    {
      label: "Send Copied Text Now (Ctrl+Alt+9)",
      click: async () => {
        const text = clipboard.readText();
        const ok = await pushClipboardTextToMyDevices(text);
        if (!ok && mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      },
    },
    {
      label: "Auto-Sync PC Clipboard to My Devices",
      type: "checkbox",
      checked: Boolean(cfg.autoClipSync),
      click: (item) => {
        const next = { ...readConfig(), autoClipSync: item.checked };
        writeConfig(next);
        updateClipboardWatcher(item.checked);
      },
    },
    { type: "separator" },
    {
      label: "Reload App",
      click: () => {
        const cfgNow = readConfig();
        mainWindow?.loadURL(cfgNow.serverUrl || DEFAULT_APP_URL);
      },
    },
    {
      label: "Quit Completely",
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    createWindow();
    const cfg = readConfig();

    tray = new Tray(getAppIcon());
    tray.setToolTip("Ninety7 Connect — School Ecosystem");
    tray.on("click", () => {
      if (mainWindow) {
        if (mainWindow.isVisible()) mainWindow.focus();
        else mainWindow.show();
      }
    });
    refreshTrayMenu();
    updateClipboardWatcher(Boolean(cfg.autoClipSync));

    globalShortcut.register("CommandOrControl+Alt+9", () => {
      if (mainWindow) {
        mainWindow.show();
        mainWindow.focus();
      }
    });

    ipcMain.handle("desktop:get-config", () => readConfig());
    ipcMain.handle("desktop:set-server-url", (_ev, url) => {
      if (typeof url === "string" && /^https?:\/\//i.test(url)) {
        const next = { ...readConfig(), serverUrl: url };
        writeConfig(next);
        mainWindow?.loadURL(url);
        return true;
      }
      return false;
    });
    ipcMain.handle("desktop:retry-load", () => {
      const latest = readConfig();
      mainWindow?.loadURL(latest.serverUrl || DEFAULT_APP_URL);
    });
  });

  app.on("before-quit", () => {
    isQuitting = true;
    globalShortcut.unregisterAll();
    if (clipWatchTimer) clearInterval(clipWatchTimer);
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin" && isQuitting) {
      app.quit();
    }
  });
}
