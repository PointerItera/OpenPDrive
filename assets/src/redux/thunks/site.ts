import { getSiteConfig } from "../../api/api.ts";
import { AppError } from "../../api/request.ts";
import SessionManager from "../../session";
import { applySetting, configFailed, isSiteConfig } from "../siteConfigSlice.ts";
import { AppThunk } from "../store.ts";

// A response from before a login or a later refresh must not replace newer settings.
const latest = new Map<string, symbol>();
export function loadSiteConfig(section: string): AppThunk<Promise<boolean>> {
  return async (dispatch, getState) => {
    if (!Object.prototype.hasOwnProperty.call(getState().siteConfig, section)) return false;
    const request = Symbol();
    latest.set(section, request);
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt) await new Promise((resolve) => window.setTimeout(resolve, 400));
      if (latest.get(section) !== request) return false;
      try {
        const config = await dispatch(getSiteConfig(section, attempt > 0));
        if (latest.get(section) !== request) return false;
        if (!isSiteConfig(config, section)) continue;
        dispatch(applySetting({ section, config }));
        try {
          localStorage.setItem(`siteConfigCache_${section}`, JSON.stringify(config));
        } catch {
          // The live configuration is still usable when browser storage is full.
        }
        return true;
      } catch (error) {
        if (error instanceof AppError || (error instanceof Error && error.name === "CanceledError")) break;
      }
    }
    if (latest.get(section) === request) dispatch(configFailed(section));
    return false;
  };
}

export function updateSiteConfig(): AppThunk {
  return async (dispatch, getState) => {
    if (!(await dispatch(loadSiteConfig("basic")))) return;
    const {
      siteConfig: { basic },
    } = getState();
    if (basic.config.user) {
      SessionManager.updateUserIfExist(basic.config.user);
    }
  };
}
