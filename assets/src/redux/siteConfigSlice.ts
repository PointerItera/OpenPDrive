import { createSlice, PayloadAction } from "@reduxjs/toolkit";
import { Viewer, ViewerPlatform } from "../api/explorer.ts";
import { SiteConfig } from "../api/site.ts";
import { ExpandedIconSettings, FileTypeIconSetting } from "../component/FileManager/Explorer/FileTypeIcon.tsx";
import SessionManager from "../session/index.ts";
import Boolset from "../util/boolset.ts";
import { ExpandedViewerSetting } from "./thunks/viewer.ts";

declare global {
  interface Window {
    subTitle: string;
  }
}

export enum ConfigLoadState {
  NotLoaded,
  CacheHit,
  Loaded,
  Failed,
}

export interface SiteConfigSlice {
  [key: string]: {
    loaded: ConfigLoadState;
    config: SiteConfig;
    typed?: any;
  };
}

const initialState: SiteConfigSlice = {
  login: {
    loaded: ConfigLoadState.NotLoaded,
    config: {},
  },
  basic: {
    loaded: ConfigLoadState.NotLoaded,
    config: {},
  },
  explorer: {
    loaded: ConfigLoadState.NotLoaded,
    config: {},
  },
  emojis: {
    loaded: ConfigLoadState.NotLoaded,
    config: {},
  },
  app: {
    loaded: ConfigLoadState.NotLoaded,
    config: {},
  },
  vas: { loaded: ConfigLoadState.NotLoaded, config: {} },
  thumb: {
    loaded: ConfigLoadState.NotLoaded,
    config: {},
  },
};

export let Viewers: ExpandedViewerSetting = {};
export let ViewersByID: { [key: string]: Viewer } = {};

const preProcessors: {
  [key: string]: (config: SiteConfig) => any;
} = {
  explorer: (config: SiteConfig) => {
    let icons: ExpandedIconSettings = {};
    try {
      const iconSettings = <FileTypeIconSetting[]>JSON.parse(config.icons ?? "[]");
      iconSettings.forEach((item) => {
        item.exts.forEach((ext) => {
          icons[ext] = { ...item, exts: [] };
        });
      });
    } catch (e) {
      console.warn("Failed to parse icons config", e);
    }

    Viewers = {};
    ViewersByID = {};
    const isMobile = window.matchMedia("(max-width: 768px)").matches;
    config.file_viewers?.forEach((group) => {
      group.viewers.forEach((viewer) => {
        if (viewer.disabled) {
          return;
        }

        if (viewer.required_group_permission) {
          const group = SessionManager.currentUserGroup();
          if (!group) {
            return;
          }

          const groupBs = new Boolset(group.permission);
          if (viewer.required_group_permission.some((p) => !groupBs.enabled(p))) {
            return;
          }
        }

        const platform = viewer.platform || ViewerPlatform.all;
        if (platform !== ViewerPlatform.all && platform !== (isMobile ? ViewerPlatform.mobile : ViewerPlatform.pc)) {
          return;
        }

        ViewersByID[viewer.id] = viewer;
        const simplified: Viewer = viewer;
        viewer.exts.forEach((ext) => {
          if (Viewers[ext] === undefined) {
            Viewers[ext] = [];
          }
          Viewers[ext].push(simplified);
        });
      });
    });
    return { icons };
  },
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

export const isSiteConfig = (value: unknown, section: string): value is SiteConfig => {
  if (!isObject(value)) return false;
  if (section === "login") {
    // False flags can all be omitted by the server.
    return Object.entries(value).every(([key, field]) =>
      ["tos_url", "privacy_policy_url"].includes(key)
        ? typeof field === "string"
        : ["login_captcha", "reg_captcha", "forget_captcha", "authn", "register_enabled"].includes(key) &&
          typeof field === "boolean",
    );
  }
  if (section === "basic") {
    if (typeof value.title !== "string" && typeof value.instance_id !== "string") return false;
    if (
      value.custom_nav_items != null &&
      (!Array.isArray(value.custom_nav_items) ||
        !value.custom_nav_items.every(
          (item) =>
            isObject(item) &&
            typeof item.url === "string" &&
            typeof item.name === "string" &&
            (item.group_ids == null || Array.isArray(item.group_ids)),
        ))
    )
      return false;
  }
  if (section === "explorer" && value.file_viewers != null) {
    return (
      Array.isArray(value.file_viewers) &&
      value.file_viewers.every(
        (group) =>
          isObject(group) &&
          Array.isArray(group.viewers) &&
          group.viewers.every(
            (viewer) =>
              isObject(viewer) &&
              Array.isArray(viewer.exts) &&
              (viewer.required_group_permission == null || Array.isArray(viewer.required_group_permission)),
          ),
      )
    );
  }
  return true;
};

const loadSiteConfigCache = (initial: SiteConfigSlice): SiteConfigSlice => {
  Object.entries(initial).forEach(([key, _value]) => {
    if (key === "login") {
      const inline = document.getElementById("opd-login-config")?.textContent;
      if (inline) {
        try {
          const login: unknown = JSON.parse(inline);
          if (isSiteConfig(login, key)) {
            initial.login = { config: login, loaded: ConfigLoadState.CacheHit };
            return;
          }
        } catch {
          // Static previews and older backends may serve the placeholder unchanged.
        }
      }
    }
    try {
      const cacheContent = localStorage.getItem(`siteConfigCache_${key}`);
      if (cacheContent == null) return;
      const configCache: unknown = JSON.parse(cacheContent);
      if (!isSiteConfig(configCache, key)) {
        localStorage.removeItem(`siteConfigCache_${key}`);
        return;
      }
      const typed = preProcessors[key]?.(configCache);
      initial[key].loaded = ConfigLoadState.CacheHit;
      initial[key].config = configCache;
      if (preProcessors[key]) {
        initial[key].typed = typed;
      }
    } catch {
      // The live request still supplies settings when browser storage is unavailable.
    }
  });

  // 更改站点标题
  document.title = initial["basic"].config.title ?? "";

  return initial;
};

export const siteConfigSlice = createSlice({
  name: "siteConfig",
  initialState: loadSiteConfigCache(initialState),
  // The `reducers` field lets us define reducers and generate associated actions
  reducers: {
    configFailed: (state, action: PayloadAction<string>) => {
      const entry = state[action.payload];
      if (entry?.loaded === ConfigLoadState.NotLoaded) entry.loaded = ConfigLoadState.Failed;
    },
    applySetting: (
      state,
      action: PayloadAction<{
        section: string;
        config: SiteConfig;
      }>,
    ) => {
      state[action.payload.section].loaded = ConfigLoadState.Loaded;
      state[action.payload.section].config = action.payload.config;
      if (preProcessors[action.payload.section]) {
        state[action.payload.section].typed = preProcessors[action.payload.section](action.payload.config);
      }
    },
  },
  // // The `extraReducers` field lets the slice handle actions defined elsewhere,
  // // including actions generated by createAsyncThunk or in other slices.
  // extraReducers: (builder) => {
  //     builder
  //         .addCase(incrementAsync.pending, (state) => {
  //             state.status = "loading";
  //         })
  //         .addCase(incrementAsync.fulfilled, (state, action) => {
  //             state.status = "idle";
  //             state.value += action.payload;
  //         })
  //         .addCase(incrementAsync.rejected, (state) => {
  //             state.status = "failed";
  //         });
  // },
});

export default siteConfigSlice.reducer;
export const { applySetting, configFailed } = siteConfigSlice.actions;
