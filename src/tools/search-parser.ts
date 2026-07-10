import { API_LIMITS } from '../utils/constants.js';
import { logger } from '../utils/logger.js';

interface ApiSearchResult {
  documentation?: {
    metadata: {
      permalink: string;
      kind: string;
      title: string;
      description: string;
      hierarchy?: string;
      availability?: string;
    };
  };
  devsite?: {
    metadata: {
      title: string;
      sourceURL: string;
      description?: string;
    };
  };
  developer?: {
    metadata: {
      titles: string[];
      permalinks: string[];
      descriptions: string[];
      itemTypes: string[];
      projectNames: string[];
      thumbnailLinks: string[];
    };
  };
}

interface FlatResult {
  title: string;
  url: string;
  type: string;
  description: string;
  framework?: string;
  availability?: string;
  source: string;
}

export function parseSearchResults(
  data: { results: ApiSearchResult[] },
  query: string,
  searchUrl: string,
  filterType: string = 'all',
): { content: Array<{ type: string; text: string }> } {
  try {
    const results = flattenResults(data.results || [], filterType);
    const formattedContent = formatSearchResults(results, query, filterType, searchUrl);
    return {
      content: [{ type: 'text', text: formattedContent }],
    };
  } catch (error) {
    logger.error('Error parsing search results:', error);
    return {
      content: [{
        type: 'text',
        text: `Error parsing search results: ${error instanceof Error ? error.message : 'Unknown error'}`,
      }],
    };
  }
}

function flattenResults(apiResults: ApiSearchResult[], filterType: string): FlatResult[] {
  const limit = API_LIMITS.MAX_SEARCH_RESULTS;
  const results: FlatResult[] = [];

  for (const item of apiResults) {
    if (results.length >= limit) break;

    if (item.documentation) {
      if (!matchesFilter(filterType, 'documentation')) continue;
      const m = item.documentation.metadata;
      const framework = m.hierarchy ? m.hierarchy.split(' > ')[0] : undefined;
      results.push({
        title: m.title,
        url: m.permalink,
        type: m.kind === 'collection' ? 'documentation' : 'symbol',
        description: m.description,
        framework,
        availability: m.availability,
        source: 'documentation',
      });
    } else if (item.devsite) {
      if (!matchesFilter(filterType, 'guide')) continue;
      const m = item.devsite.metadata;
      results.push({
        title: m.title,
        url: m.sourceURL,
        type: 'guide',
        description: m.description || '',
        source: 'devsite',
      });
    } else if (item.developer) {
      if (!matchesFilter(filterType, 'video')) continue;
      const m = item.developer.metadata;
      for (let i = 0; i < Math.min(m.titles.length, m.permalinks.length); i++) {
        if (results.length >= limit) break;
        results.push({
          title: m.titles[i],
          url: m.permalinks[i],
          type: (m.itemTypes[i] || 'video').toLowerCase(),
          description: m.descriptions[i] || '',
          source: 'developer',
        });
      }
    }
  }

  return results;
}

function matchesFilter(filterType: string, resultCategory: string): boolean {
  if (filterType === 'all') return true;
  if (filterType === 'documentation') return resultCategory === 'documentation' || resultCategory === 'symbol';
  if (filterType === 'sample') return false; // sample code isn't in this API
  if (filterType === 'video') return resultCategory === 'video';
  return true;
}

export function formatSearchResults(
  results: FlatResult[],
  query: string,
  filterType: string,
  searchUrl: string,
): string {
  let content = '';

  content += '# Apple Developer Search Results\n\n';
  content += `**Query:** "${query}"\n`;
  content += `**Filter:** ${filterType}\n`;
  content += `**Results found:** ${results.length}\n\n`;

  if (results.length === 0) {
    content += '## No Results Found\n\n';
    content += `No results found for "${query}".\n\n`;
    content += '### Suggestions:\n';
    content += '- Try using different keywords\n';
    content += '- Check spelling\n';
    content += '- Use more general terms\n';
    content += '- Try searching for framework names (e.g., "SwiftUI", "UIKit")\n\n';
    content += `[View search on Apple Developer](${searchUrl})`;
    return content;
  }

  const docResults = results.filter(r => r.source === 'documentation');
  const guideResults = results.filter(r => r.source === 'devsite');
  const videoResults = results.filter(r => r.source === 'developer');

  if (docResults.length > 0) {
    content += '## API Documentation\n\n';
    docResults.forEach((r, i) => { content += formatResult(r, i + 1); });
  }

  if (guideResults.length > 0) {
    content += '## Guides & Dev Site\n\n';
    guideResults.forEach((r, i) => { content += formatResult(r, i + 1); });
  }

  if (videoResults.length > 0) {
    content += '## Videos & Sessions\n\n';
    videoResults.forEach((r, i) => { content += formatResult(r, i + 1); });
  }

  content += `\n---\n\n[View all results on Apple Developer](${searchUrl})`;

  return content;
}

function formatResult(result: FlatResult, index: number): string {
  let c = '';
  c += `### ${index}. ${result.title}\n\n`;

  if (result.availability) {
    c += `**Availability:** ${result.availability}\n`;
  }
  if (result.framework) {
    c += `**Framework:** ${result.framework}\n`;
  }
  c += `**Type:** ${result.type}\n`;

  if (result.description) {
    c += `**Description:** ${result.description}\n`;
  }

  c += `**URL:** ${result.url}\n\n`;
  return c;
}
