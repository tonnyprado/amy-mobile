/**
 * Configuración centralizada de la API para móvil
 *
 * IMPORTANTE: La URL del backend se obtiene de forma dinámica desde:
 * 1. Configuración remota (Vercel - https://mendiolalogistics.com/backend-config.json)
 * 2. Caché local (AsyncStorage)
 * 3. Configuración del build (app.config.js)
 * 4. URL por defecto
 *
 * Esto permite actualizar la URL del tunnel sin necesidad de rebuild.
 */

import Constants from 'expo-constants';
import { getToken } from '../utils/secureStorage';
import { validateRequestUrl } from '../utils/networkSecurity';
import { getBackendConfig } from '../services/remoteConfigService';

// Obtener configuración desde app.config.js (extra) - usado como fallback
const APP_ENV = Constants.expoConfig?.extra?.APP_ENV || 'development';
const API_BASE_URL_FROM_CONFIG = Constants.expoConfig?.extra?.API_BASE_URL;

// URL dinámica que se actualiza al iniciar la app
let DYNAMIC_API_BASE_URL = null;
let CONFIG_INITIALIZED = false;

// Inicializar configuración dinámica
async function initializeConfig() {
  if (CONFIG_INITIALIZED) {
    return;
  }

  try {
    console.log('[API Config] 🚀 Inicializando configuración dinámica...');
    const config = await getBackendConfig();

    DYNAMIC_API_BASE_URL = config.apiUrl;
    CONFIG_INITIALIZED = true;

    console.log('=== API Configuration (Dynamic) ===');
    console.log('Environment:', APP_ENV);
    console.log('Config Source:', config.source);
    console.log('API Base URL:', DYNAMIC_API_BASE_URL);
    console.log('Last Updated:', config.lastUpdated || 'N/A');
    console.log('__DEV__:', __DEV__);
    console.log('===================================');
  } catch (error) {
    console.error('[API Config] ❌ Error inicializando configuración dinámica:', error);
    // Fallback a URL del build
    DYNAMIC_API_BASE_URL = API_BASE_URL_FROM_CONFIG || 'https://amy-backend-minutaapi.onrender.com';
    CONFIG_INITIALIZED = true;
  }
}

// Obtener URL base (síncrono, para compatibilidad)
const getApiBaseUrl = () => {
  if (DYNAMIC_API_BASE_URL) {
    return DYNAMIC_API_BASE_URL;
  }

  // Fallback temporal mientras se inicializa
  return API_BASE_URL_FROM_CONFIG || 'https://amy-backend-minutaapi.onrender.com';
};

// Base URL de la API (síncrono para compatibilidad con código existente)
export const API_BASE_URL = getApiBaseUrl();

// Exportar función para refrescar configuración manualmente
export const refreshApiConfig = async () => {
  console.log('[API Config] 🔄 Refrescando configuración...');
  CONFIG_INITIALIZED = false;
  await initializeConfig();
  return getApiBaseUrl();
};

// Exportar función para obtener URL actual
export const getCurrentApiUrl = () => getApiBaseUrl();

// Inicializar config al importar el módulo
initializeConfig();

// Timeout para peticiones
const REQUEST_TIMEOUT = 15000;  // 15 segundos para peticiones normales
const AUTH_TIMEOUT = 10000;     // 10 segundos para auth
const WRITE_TIMEOUT = 10000;    // 10 segundos para escrituras (actividades, intentos)
const READ_PEDIDOS_TIMEOUT = 20000; // 20 segundos para cargar pedidos (pueden ser muchos)

function isFormDataBody(body) {
  return typeof FormData !== 'undefined' && body instanceof FormData;
}

// Helper para agregar timeout a fetch
function fetchWithTimeout(url, options = {}, timeout = REQUEST_TIMEOUT) {
  return Promise.race([
    fetch(url, options),
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Request timeout')), timeout)
    )
  ]);
}

// Helper para hacer peticiones HTTP
export const apiClient = {
  /**
   * Wrapper de fetch que agrega la base URL y token automáticamente
   * @param {string} endpoint - Endpoint relativo (ej: '/api/usuarios/login')
   * @param {RequestInit} options - Opciones de fetch
   * @returns {Promise<Response>}
   */
  fetch: async (endpoint, options = {}) => {
    // Asegurar que la config esté inicializada antes de hacer requests
    if (!CONFIG_INITIALIZED) {
      await initializeConfig();
    }

    // Usar la URL dinámica actualizada
    const baseUrl = getApiBaseUrl();
    const url = `${baseUrl}${endpoint}`;

    // Log para debugging (siempre)
    console.log('[apiClient] Fetch URL:', url);
    console.log('[apiClient] Method:', options.method || 'GET');

    // Validar seguridad de la conexión
    try {
      validateRequestUrl(url);
      console.log('[apiClient] URL validation passed');
    } catch (error) {
      console.error('[apiClient] URL validation failed:', error.message);
      throw error;
    }

    // Agregar headers por defecto (compresión gzip y token JWT)
    options.headers = {
      'Accept-Encoding': 'gzip, deflate',
      ...options.headers,
    };

    // Agregar token JWT desde SecureStore
    try {
      const token = await getToken();
      if (token) {
        options.headers = {
          ...options.headers,
          'Authorization': `Bearer ${token}`
        };
      }
    } catch (error) {
      if (__DEV__) {
        console.warn('No se pudo obtener token:', error);
      }
    }

    // Determinar timeout según tipo de endpoint
    const isAuthEndpoint = endpoint.includes('/login') || endpoint.includes('/auth');
    const isWriteEndpoint = endpoint.includes('/actividades') ||
                            endpoint.includes('/intento-entrega') ||
                            endpoint.includes('/recorrido');
    const isPedidosEndpoint = endpoint.includes('/pedidos/repartidor');
    const timeout = isAuthEndpoint ? AUTH_TIMEOUT :
                    isWriteEndpoint ? WRITE_TIMEOUT :
                    isPedidosEndpoint ? READ_PEDIDOS_TIMEOUT :
                    REQUEST_TIMEOUT;

    return fetchWithTimeout(url, options, timeout);
  },

  /**
   * GET request
   */
  get: (endpoint, options = {}) => {
    return apiClient.fetch(endpoint, {
      ...options,
      method: 'GET',
    });
  },

  /**
   * POST request
   */
  post: (endpoint, body, options = {}) => {
    const isFormData = isFormDataBody(body);
    return apiClient.fetch(endpoint, {
      ...options,
      method: 'POST',
      headers: {
        ...options.headers,
        ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
      },
      body: isFormData ? body : JSON.stringify(body),
    });
  },

  /**
   * PUT request
   */
  put: (endpoint, body, options = {}) => {
    const isFormData = isFormDataBody(body);
    return apiClient.fetch(endpoint, {
      ...options,
      method: 'PUT',
      headers: {
        ...options.headers,
        ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
      },
      body: isFormData ? body : JSON.stringify(body),
    });
  },

  /**
   * DELETE request
   */
  delete: (endpoint, options = {}) => {
    return apiClient.fetch(endpoint, {
      ...options,
      method: 'DELETE',
    });
  },
};

export default apiClient;
