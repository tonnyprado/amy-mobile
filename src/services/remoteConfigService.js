/**
 * Servicio para obtener configuración remota del backend
 *
 * Este servicio obtiene la URL del backend desde un archivo JSON remoto
 * hospedado en Vercel. Permite actualizar la URL del tunnel sin necesidad
 * de rebuild de la app móvil.
 *
 * Flujo:
 * 1. Al iniciar la app, hace fetch de la config remota
 * 2. Cachea la URL en AsyncStorage
 * 3. Si no hay conexión, usa la URL cacheada
 * 4. Si no hay cache, usa la URL por defecto del build
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';

// URL del archivo de configuración remoto (hospedado en Vercel)
const REMOTE_CONFIG_URL = 'https://mendiolalogistics.com/backend-config.json';

// Keys para AsyncStorage
const STORAGE_KEYS = {
  API_URL: '@amy_backend_api_url',
  WEBSOCKET_URL: '@amy_backend_websocket_url',
  LAST_UPDATED: '@amy_config_last_updated',
  CONFIG_CACHE: '@amy_remote_config_cache',
};

// Timeout para fetch de config (5 segundos)
const CONFIG_FETCH_TIMEOUT = 5000;

/**
 * Hace fetch del archivo de configuración remoto con timeout
 */
async function fetchRemoteConfig() {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), CONFIG_FETCH_TIMEOUT);

  try {
    const response = await fetch(REMOTE_CONFIG_URL, {
      method: 'GET',
      headers: {
        'Cache-Control': 'no-cache',
        'Pragma': 'no-cache',
      },
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }

    const config = await response.json();

    console.log('[RemoteConfig] ✅ Configuración remota obtenida:', {
      url: config.backend?.apiUrl,
      lastUpdated: config.lastUpdated,
    });

    return config;
  } catch (error) {
    clearTimeout(timeoutId);

    if (error.name === 'AbortError') {
      console.warn('[RemoteConfig] ⚠️ Timeout al obtener configuración remota');
    } else {
      console.warn('[RemoteConfig] ⚠️ Error al obtener configuración remota:', error.message);
    }

    return null;
  }
}

/**
 * Guarda la configuración en caché local
 */
async function cacheConfig(config) {
  try {
    await AsyncStorage.multiSet([
      [STORAGE_KEYS.API_URL, config.backend.apiUrl],
      [STORAGE_KEYS.WEBSOCKET_URL, config.backend.websocketUrl],
      [STORAGE_KEYS.LAST_UPDATED, config.lastUpdated],
      [STORAGE_KEYS.CONFIG_CACHE, JSON.stringify(config)],
    ]);

    console.log('[RemoteConfig] 💾 Configuración guardada en caché');
  } catch (error) {
    console.error('[RemoteConfig] ❌ Error guardando caché:', error);
  }
}

/**
 * Obtiene la configuración cacheada
 */
async function getCachedConfig() {
  try {
    const values = await AsyncStorage.multiGet([
      STORAGE_KEYS.API_URL,
      STORAGE_KEYS.WEBSOCKET_URL,
      STORAGE_KEYS.LAST_UPDATED,
    ]);

    const apiUrl = values[0][1];
    const websocketUrl = values[1][1];
    const lastUpdated = values[2][1];

    if (apiUrl && websocketUrl) {
      console.log('[RemoteConfig] 📦 Usando configuración cacheada:', {
        url: apiUrl,
        lastUpdated: lastUpdated,
      });

      return {
        backend: {
          apiUrl,
          websocketUrl,
        },
        lastUpdated,
        source: 'cache',
      };
    }

    return null;
  } catch (error) {
    console.error('[RemoteConfig] ❌ Error leyendo caché:', error);
    return null;
  }
}

/**
 * Obtiene la URL del backend desde la configuración del build
 * (fallback final)
 */
function getBuildConfig() {
  const apiUrl = Constants.expoConfig?.extra?.API_BASE_URL;

  if (apiUrl) {
    console.log('[RemoteConfig] 🔧 Usando configuración del build:', apiUrl);
    return {
      backend: {
        apiUrl,
        websocketUrl: `${apiUrl}/ws`,
      },
      source: 'build',
    };
  }

  return null;
}

/**
 * Obtiene la configuración del backend (con sistema de fallbacks)
 *
 * Prioridad:
 * 1. Configuración remota (Vercel)
 * 2. Configuración cacheada (AsyncStorage)
 * 3. Configuración del build (Constants)
 * 4. URL por defecto hardcoded
 *
 * @returns {Promise<{apiUrl: string, websocketUrl: string, source: string}>}
 */
export async function getBackendConfig() {
  console.log('[RemoteConfig] 🔍 Obteniendo configuración del backend...');

  // 1. Intentar obtener config remota
  const remoteConfig = await fetchRemoteConfig();
  if (remoteConfig?.backend?.apiUrl) {
    // Cachear para uso futuro
    await cacheConfig(remoteConfig);

    return {
      apiUrl: remoteConfig.backend.apiUrl,
      websocketUrl: remoteConfig.backend.websocketUrl,
      source: 'remote',
      lastUpdated: remoteConfig.lastUpdated,
    };
  }

  // 2. Fallback a configuración cacheada
  const cachedConfig = await getCachedConfig();
  if (cachedConfig) {
    return {
      apiUrl: cachedConfig.backend.apiUrl,
      websocketUrl: cachedConfig.backend.websocketUrl,
      source: 'cache',
      lastUpdated: cachedConfig.lastUpdated,
    };
  }

  // 3. Fallback a configuración del build
  const buildConfig = getBuildConfig();
  if (buildConfig) {
    return {
      apiUrl: buildConfig.backend.apiUrl,
      websocketUrl: buildConfig.backend.websocketUrl,
      source: 'build',
    };
  }

  // 4. Fallback final a URL por defecto
  const defaultUrl = 'https://amy-backend-minutaapi.onrender.com';
  console.warn('[RemoteConfig] ⚠️ Usando URL por defecto:', defaultUrl);

  return {
    apiUrl: defaultUrl,
    websocketUrl: `${defaultUrl}/ws`,
    source: 'default',
  };
}

/**
 * Fuerza una actualización de la configuración remota
 */
export async function refreshBackendConfig() {
  console.log('[RemoteConfig] 🔄 Forzando actualización de configuración...');

  const remoteConfig = await fetchRemoteConfig();
  if (remoteConfig?.backend?.apiUrl) {
    await cacheConfig(remoteConfig);
    return {
      apiUrl: remoteConfig.backend.apiUrl,
      websocketUrl: remoteConfig.backend.websocketUrl,
      source: 'remote',
      lastUpdated: remoteConfig.lastUpdated,
    };
  }

  return null;
}

/**
 * Obtiene la última fecha de actualización del config
 */
export async function getConfigLastUpdated() {
  try {
    const lastUpdated = await AsyncStorage.getItem(STORAGE_KEYS.LAST_UPDATED);
    return lastUpdated || null;
  } catch (error) {
    return null;
  }
}

/**
 * Limpia el caché de configuración (para debugging)
 */
export async function clearConfigCache() {
  try {
    await AsyncStorage.multiRemove(Object.values(STORAGE_KEYS));
    console.log('[RemoteConfig] 🗑️ Caché de configuración limpiado');
  } catch (error) {
    console.error('[RemoteConfig] ❌ Error limpiando caché:', error);
  }
}
