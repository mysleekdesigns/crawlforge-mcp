/**
 * Search Provider Factory
 *
 * Creates search adapter instances.
 * - Production: Uses the CrawlForge API's web search (users with CrawlForge API key)
 * - Creator Mode without a CrawlForge API key: Uses Brave Search API directly (BRAVE_SEARCH_API_KEY)
 */

import { CrawlForgeSearchAdapter } from './crawlforgeSearch.js';
import { BraveSearchAdapter } from './braveSearch.js';
import { SEARCH_WEB_CREDITS } from '../batchSearch.js';

export class SearchProviderFactory {
  /**
   * Create a search adapter
   * @param {string} apiKey - CrawlForge API key (optional for Creator Mode)
   * @param {Object} options - Configuration options
   * @param {string} options.apiBaseUrl - Custom API base URL (optional)
   * @param {boolean} options.creatorMode - Whether Creator Mode is enabled
   * @param {string} options.braveApiKey - Brave Search API key (for Creator Mode)
   * @returns {CrawlForgeSearchAdapter|BraveSearchAdapter} Search adapter instance
   */
  static createAdapter(apiKey, options = {}) {
    // In Creator Mode without CrawlForge API key, call Brave directly.
    if (!apiKey && options.creatorMode) {
      const braveApiKey = options.braveApiKey || process.env.BRAVE_SEARCH_API_KEY;
      if (!braveApiKey) {
        throw new Error(
          'Creator Mode requires BRAVE_SEARCH_API_KEY or a CrawlForge API key.\n' +
          'Get a Brave key at: https://api-dashboard.search.brave.com/'
        );
      }

      // Status message → stderr so stdout stays clean (MCP JSON-RPC / CLI --json).
      console.error('🔍 Creator Mode: Using Brave Search API directly');
      return new BraveSearchAdapter(braveApiKey);
    }

    // Production mode requires CrawlForge API key
    if (!apiKey) {
      throw new Error('CrawlForge API key is required for search functionality');
    }

    return new CrawlForgeSearchAdapter(
      apiKey,
      // www is the live API host — api.crawlforge.dev does not resolve.
      options.apiBaseUrl || 'https://www.crawlforge.dev'
    );
  }

  /**
   * Get supported providers
   * @returns {Array<string>} List of supported providers
   */
  static getSupportedProviders() {
    return ['crawlforge', 'brave'];
  }

  /**
   * Check if provider is available
   * @param {string} apiKey - CrawlForge API key
   * @param {Object} options - Configuration options
   * @returns {boolean} True if a provider is available
   */
  static isProviderAvailable(apiKey, options = {}) {
    // CrawlForge API key available
    if (apiKey) return true;

    // Creator Mode with a Brave key
    if (options.creatorMode) {
      return !!(options.braveApiKey || process.env.BRAVE_SEARCH_API_KEY);
    }

    return false;
  }

  /**
   * Get provider capabilities
   * @param {string} provider - Provider name ('crawlforge' or 'brave')
   * @returns {Object} Provider capabilities
   */
  static getProviderCapabilities(provider = 'crawlforge') {
    if (provider === 'brave') {
      return {
        requiresApiKey: true,
        apiKeyType: 'Brave Search API key',
        supportsPagination: true,
        supportsLanguageFilter: true,
        supportsDateFilter: true,
        supportsSiteFilter: true,
        supportsFileTypeFilter: true,
        supportsSafeSearch: true,
        supportsLocalization: true,
        supportsCountryTargeting: true,
        maxResultsPerRequest: 20,
        rateLimit: 'Based on your Brave plan',
        creditCost: 'N/A (direct API)',
        features: [
          'Brave Search API',
          'Full text search',
          'Image metadata',
          'Exact phrase matching',
          'Boolean operators',
          'Site-specific search',
          'File type filtering',
          'Date range filtering',
          'Language filtering',
          'Country targeting',
          'Safe search',
          'Rich snippets'
        ],
        benefits: [
          'Direct Brave API access',
          'No proxy overhead',
          'Creator Mode only'
        ]
      };
    }

    return {
      requiresApiKey: true,
      apiKeyType: 'CrawlForge API key',
      supportsPagination: true,
      supportsLanguageFilter: true,
      supportsDateFilter: true,
      supportsSiteFilter: true,
      supportsFileTypeFilter: true,
      supportsSafeSearch: true,
      supportsLocalization: true,
      supportsCountryTargeting: true,
      maxResultsPerRequest: 100,
      rateLimit: 'Based on your CrawlForge plan',
      creditCost: `${SEARCH_WEB_CREDITS} credits per search`,
      features: [
        'Web search results via the CrawlForge API (Brave Search API)',
        'No search API credentials needed',
        'Full text search',
        'Image metadata',
        'Exact phrase matching',
        'Boolean operators',
        'Site-specific search',
        'File type filtering',
        'Date range filtering',
        'Language filtering',
        'Country targeting',
        'Safe search',
        'Localization support',
        'Rich snippets'
      ],
      benefits: [
        'Simplified authentication (one API key)',
        'Unified billing through CrawlForge',
        'Enterprise-grade reliability',
        'No search API quota management',
        'Built-in rate limiting',
        'Credit-based pricing'
      ]
    };
  }

  /**
   * Compare providers
   * @returns {Array<Object>} Provider comparison
   */
  static compareProviders() {
    return [
      {
        name: 'crawlforge',
        ...SearchProviderFactory.getProviderCapabilities('crawlforge')
      },
      {
        name: 'brave',
        ...SearchProviderFactory.getProviderCapabilities('brave')
      }
    ];
  }
}

export default SearchProviderFactory;
