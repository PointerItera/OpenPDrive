import { getSiteConfig } from "../../api/api.ts";
import SessionManager from "../../session";
import { applySetting, isSiteConfig } from "../siteConfigSlice.ts";
import { AppThunk } from "../store.ts";

export function loadSiteConfig(section: string): AppThunk {
  return async (dispatch, _getState) => {
    let siteConfig = await dispatch(getSiteConfig(section));
    // A proxy may serve an HTML error page with HTTP 200. Keep the last good
    // configuration and retry the read once without reusing that response.
    if (!isSiteConfig(siteConfig)) {
      siteConfig = await dispatch(getSiteConfig(section, true));
      if (!isSiteConfig(siteConfig)) {
        console.warn("Invalid site configuration response", section);
        return;
      }
    }
    dispatch(
      applySetting({
        section: section,
        config: siteConfig,
      }),
    );
    localStorage.setItem(`siteConfigCache_${section}`, JSON.stringify(siteConfig));
  };
}

export function updateSiteConfig(): AppThunk {
  return async (dispatch, getState) => {
    await dispatch(loadSiteConfig("basic"));
    const {
      siteConfig: { basic },
    } = getState();
    if (basic.config.user) {
      SessionManager.updateUserIfExist(basic.config.user);
    }
  };
}
