#!/usr/bin/env tsx

/**
 * WWDC Data Generation Script
 *
 * Scrapes Apple's WWDC website and generates the bundled JSON data files.
 * Designed for deterministic, rate-limited, resume-safe data generation.
 *
 * Usage:
 *   npx tsx scripts/generate-wwdc-data.ts                    # Generate WWDC26 data
 *   npx tsx scripts/generate-wwdc-data.ts --year 2026        # Specific year
 *   npx tsx scripts/generate-wwdc-data.ts --year all         # Regenerate all years
 *   npx tsx scripts/generate-wwdc-data.ts --skip-existing    # Skip already-downloaded
 *   npx tsx scripts/generate-wwdc-data.ts --concurrency 3    # Polite concurrency
 *   npx tsx scripts/generate-wwdc-data.ts --dry-run          # List videos without downloading
 */

import path from 'path';
import fs from 'fs/promises';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');

const DATA_DIR = path.join(PROJECT_ROOT, 'data/wwdc');
const VIDEOS_DIR = path.join(DATA_DIR, 'videos');
const BY_YEAR_DIR = path.join(DATA_DIR, 'by-year');
const BY_TOPIC_DIR = path.join(DATA_DIR, 'by-topic');
const TOPICS_JSON = path.join(DATA_DIR, 'topics.json');
const INDEX_JSON = path.join(DATA_DIR, 'index.json');

interface CliOptions {
  year: string;
  skipExisting: boolean;
  dryRun: boolean;
  force: boolean;
}

interface GenerateResult {
  year: string;
  total: number;
  completed: number;
  skipped: number;
  failed: number;
  errors: Array<{ videoId: string; error: string }>;
  duration: number;
}

interface VideoIndexEntry {
  id: string;
  year: string;
  title: string;
  topics: string[];
  duration: string;
  hasCode: boolean;
  hasTranscript: boolean;
  url: string;
  dataFile: string;
}

function parseArgs(): CliOptions {
  const args = process.argv.slice(2);
  const options: CliOptions = {
    year: '2026',
    skipExisting: true,
    dryRun: false,
    force: false,
  };

  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case '--year':
        options.year = args[++i] || '2026';
        break;
      case '--no-skip':
        options.skipExisting = false;
        break;
      case '--dry-run':
        options.dryRun = true;
        break;
      case '--force':
        options.force = true;
        break;
      case '--help':
        printHelp();
        process.exit(0);
    }
  }

  return options;
}

function printHelp(): void {
  console.log(`
WWDC Data Generation Script

Scrapes Apple's WWDC website and generates bundled JSON data files.
Extracts videos sequentially to respect Apple's rate limits (100 req/min).

Usage:
  npx tsx scripts/generate-wwdc-data.ts [options]

Options:
  --year <year>        Target WWDC year (default: 2026, use "all" for all years)
  --no-skip            Re-download existing video files
  --dry-run            List videos without downloading
  --force              Force regeneration of indexes even if no new videos
  --help               Show this help

Examples:
  npx tsx scripts/generate-wwdc-data.ts                    # WWDC26
  npx tsx scripts/generate-wwdc-data.ts --year 2026        # Same as above
  npx tsx scripts/generate-wwdc-data.ts --year all         # All years
  npx tsx scripts/generate-wwdc-data.ts --dry-run           # Preview only
`);
}

async function ensureDirectories(): Promise<void> {
  for (const dir of [DATA_DIR, VIDEOS_DIR, BY_YEAR_DIR, BY_TOPIC_DIR]) {
    await fs.mkdir(dir, { recursive: true });
  }
}

async function loadExistingMetadata(): Promise<Record<string, any>> {
  try {
    const raw = await fs.readFile(INDEX_JSON, 'utf-8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function loadExistingYearIndex(year: string): Promise<Record<string, any> | null> {
  try {
    const raw = await fs.readFile(path.join(BY_YEAR_DIR, year, 'index.json'), 'utf-8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function loadExistingTopicIndex(topicId: string): Promise<Record<string, any> | null> {
  try {
    const raw = await fs.readFile(path.join(BY_TOPIC_DIR, topicId, 'index.json'), 'utf-8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function readVideoFile(year: string, videoId: string): Promise<Record<string, any> | null> {
  try {
    const raw = await fs.readFile(path.join(VIDEOS_DIR, `${year}-${videoId}.json`), 'utf-8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function atomicWrite(filePath: string, data: any): Promise<void> {
  const tmpPath = filePath + '.tmp';
  await fs.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
  await fs.rename(tmpPath, filePath);
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Extracts videos sequentially with rate-limit awareness.
 * Apple's developer site limits to ~100 req/min.
 * Each video extraction makes ~4-5 HTTP requests, so we pace to
 * ~1 video every 3 seconds to stay well under the limit.
 */
class SequentialExtractor {
  private completed = 0;
  private total = 0;
  private failed = 0;
  private skipped = 0;
  private errors: Array<{ videoId: string; error: string }> = [];
  private year: string;
  private options: CliOptions;

  /** How long to wait between rate-limit retries (ms) */
  private static readonly RATE_LIMIT_COOLDOWN = 65_000;

  constructor(year: string, options: CliOptions) {
    this.year = year;
    this.options = options;
  }

  /**
   * Extract a single video, retrying on rate-limit errors.
   */
  async extractVideo(
    videoId: string,
    videoUrl: string,
    knownTopics?: string[],
  ): Promise<void> {
    this.total++;
    const videoPath = path.join(VIDEOS_DIR, `${this.year}-${videoId}.json`);

    // Check if file already exists
    if (this.options.skipExisting) {
      try {
        await fs.access(videoPath);
        this.skipped++;
        this.reportProgress();
        return;
      } catch {
        // Doesn't exist, continue
      }
    }

    if (this.options.dryRun) {
      this.skipped++;
      this.reportProgress();
      return;
    }

    // Attempt extraction with retries on rate-limit errors
    const maxAttempts = 5;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        process.stdout.write(`\r  [${attempt === 1 ? 'FETCH' : 'RETRY'}] WWDC${this.year} ${videoId} (attempt ${attempt}/${maxAttempts})${' '.repeat(20)}`);
        process.stdout.write('\n');

        const { extractVideoContent } = await import(
          '../src/tools/wwdc/content-extractor.js'
        );

        const video = await extractVideoContent(videoUrl, videoId, this.year, knownTopics);
        await atomicWrite(videoPath, video);
        this.completed++;
        this.reportProgress();

        // Small delay between videos to avoid rate-limit bursts
        await sleep(1500);
        return;

      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const isRateLimit =
          msg.toLowerCase().includes('rate limit') ||
          msg.toLowerCase().includes('429') ||
          msg.toLowerCase().includes('too many requests');

        if (isRateLimit && attempt < maxAttempts) {
          const waitSec = Math.round(SequentialExtractor.RATE_LIMIT_COOLDOWN / 1000);
          console.log(`  ⏳ Rate-limited. Cooling down for ${waitSec}s before retry ${attempt + 1}/${maxAttempts}...`);
          await sleep(SequentialExtractor.RATE_LIMIT_COOLDOWN);
          continue;
        }

        this.failed++;
        this.errors.push({ videoId, error: msg });
        console.error(`  [ERROR]  WWDC${this.year} ${videoId}: ${msg}`);
        this.reportProgress();
        return;
      }
    }
  }

  private reportProgress(): void {
    const done = this.completed + this.skipped + this.failed;
    const pct = this.total > 0 ? Math.round((done / this.total) * 100) : 0;
    const elapsed = this.getElapsed();
    const rate = elapsed > 0 ? Math.round(done / (elapsed / 1000 / 60)) : 0;
    process.stdout.write(
      `\r  Progress: ${done}/${this.total} (${pct}%) ` +
      `| ✓ ${this.completed} | ⏭ ${this.skipped} | ✗ ${this.failed} ` +
      `| ${rate} videos/min${' '.repeat(10)}`
    );
  }

  private startTime = Date.now();
  private getElapsed(): number {
    return Date.now() - this.startTime;
  }
}

async function extractVideoListForYear(year: string, options: CliOptions): Promise<any[]> {
  console.log(`\n📋 Discovering WWDC${year} videos...`);

  const { extractVideoList } = await import('../src/tools/wwdc/video-list-extractor.js');

  try {
    const videos = await extractVideoList(year);
    console.log(`  Found ${videos.length} videos for WWDC${year}\n`);
    return videos;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to extract video list for WWDC${year}: ${msg}`);
  }
}

async function extractTopics(options: CliOptions): Promise<any[]> {
  console.log('\n📋 Discovering topic categories...');

  const { extractAllTopics } = await import('../src/tools/wwdc/topics-extractor.js');

  try {
    const topics = await extractAllTopics();
    console.log(`  Found ${topics.length} topic categories\n`);
    return topics;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`  Warning: Failed to extract topics from web: ${msg}`);
    console.warn('  Using existing topics.json as fallback');
    const raw = await fs.readFile(TOPICS_JSON, 'utf-8');
    return JSON.parse(raw);
  }
}

async function generateYearIndex(year: string, videoFiles: string[]): Promise<void> {
  console.log(`  Generating year index for ${year}...`);

  const yearDir = path.join(BY_YEAR_DIR, year);
  await fs.mkdir(yearDir, { recursive: true });

  const videos: VideoIndexEntry[] = [];
  const topicsSet = new Set<string>();

  for (const file of videoFiles) {
    const match = file.match(/(\d{4})-(\d+)\.json$/);
    if (!match) continue;

    const [, fileYear, videoId] = match;
    if (fileYear !== year) continue;

    const videoData = await readVideoFile(year, videoId);
    if (!videoData) continue;

    const entry: VideoIndexEntry = {
      id: videoData.id,
      year: videoData.year,
      title: videoData.title,
      topics: videoData.topics || [],
      duration: videoData.duration || '',
      hasCode: videoData.hasCode || false,
      hasTranscript: videoData.hasTranscript || false,
      url: videoData.url,
      dataFile: `videos/${year}-${videoData.id}.json`,
    };

    videos.push(entry);
    for (const topic of entry.topics) {
      topicsSet.add(topic);
    }
  }

  videos.sort((a, b) => parseInt(a.id) - parseInt(b.id));

  const yearIndex = {
    year,
    videoCount: videos.length,
    topics: Array.from(topicsSet).sort(),
    videos,
  };

  await atomicWrite(path.join(yearDir, 'index.json'), yearIndex);
  console.log(`  ✓ Year index: ${videos.length} videos across ${topicsSet.size} topics`);
}

async function updateTopicIndex(
  topicId: string,
  topicName: string,
  allVideoFiles: string[],
): Promise<void> {
  const topicDir = path.join(BY_TOPIC_DIR, topicId);
  await fs.mkdir(topicDir, { recursive: true });

  const existing = await loadExistingTopicIndex(topicId);

  const topicVideos: VideoIndexEntry[] = [];
  const yearsSet = new Set<string>();

  // Collect videos belonging to this topic
  for (const file of allVideoFiles) {
    const match = file.match(/(\d{4})-(\d+)\.json$/);
    if (!match) continue;

    const [, year, videoId] = match;
    const videoData = await readVideoFile(year, videoId);
    if (!videoData) continue;

    const topicNames = [topicName, ...topicName.split(' & ')];
    const matchesTopic = (videoData.topics || []).some((t: string) =>
      topicNames.some(tn => t.toLowerCase() === tn.toLowerCase()),
    );

    if (!matchesTopic) continue;

    yearsSet.add(year);
    topicVideos.push({
      id: videoData.id,
      year: videoData.year,
      title: videoData.title,
      topics: videoData.topics || [],
      duration: videoData.duration || '',
      hasCode: videoData.hasCode || false,
      hasTranscript: videoData.hasTranscript || false,
      url: videoData.url,
      dataFile: `videos/${year}-${videoData.id}.json`,
    });
  }

  // Merge with existing videos if any
  const seen = new Set<string>();
  const merged: VideoIndexEntry[] = [];

  if (existing) {
    for (const v of existing.videos) {
      const key = `${v.year}-${v.id}`;
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(v);
      }
    }
  }

  for (const v of topicVideos) {
    const key = `${v.year}-${v.id}`;
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(v);
      yearsSet.add(v.year);
    }
  }

  merged.sort((a, b) => {
    const yearDiff = parseInt(b.year) - parseInt(a.year);
    if (yearDiff !== 0) return yearDiff;
    return parseInt(a.id) - parseInt(b.id);
  });

  const topicIndex = {
    id: topicId,
    name: topicName,
    videoCount: merged.length,
    years: Array.from(yearsSet).sort((a, b) => parseInt(b) - parseInt(a)),
    videos: merged,
  };

  await atomicWrite(path.join(topicDir, 'index.json'), topicIndex);
}

async function updateGlobalMetadata(
  allVideoFiles: string[],
  topics: any[],
): Promise<void> {
  console.log('\n  Updating global metadata...');

  const existing = await loadExistingMetadata();

  const byYear: Record<string, number> = {};
  const byTopic: Record<string, number> = {};
  const yearsSet = new Set<string>();
  let totalVideos = 0;
  let videosWithCode = 0;
  let videosWithTranscript = 0;
  let videosWithResources = 0;

  for (const file of allVideoFiles) {
    const match = file.match(/(\d{4})-(\d+)\.json$/);
    if (!match) continue;

    const [, year, videoId] = match;
    const videoData = await readVideoFile(year, videoId);
    if (!videoData) continue;

    totalVideos++;
    byYear[year] = (byYear[year] || 0) + 1;
    yearsSet.add(year);

    if (videoData.hasCode) videosWithCode++;
    if (videoData.hasTranscript) videosWithTranscript++;
    if (videoData.resources?.resourceLinks?.length) videosWithResources++;

    for (const topic of videoData.topics || []) {
      const topicEntry = topics.find(
        (t: any) => t.name.toLowerCase() === topic.toLowerCase(),
      );
      if (topicEntry) {
        byTopic[topicEntry.id] = (byTopic[topicEntry.id] || 0) + 1;
      }
    }
  }

  // Merge with existing statistics
  if (existing) {
    for (const [year, count] of Object.entries(existing.statistics.byYear)) {
      if (!byYear[year]) {
        byYear[year] = count as number;
        yearsSet.add(year);
      }
    }
    for (const [topic, count] of Object.entries(existing.statistics.byTopic)) {
      if (!byTopic[topic]) {
        byTopic[topic] = count as number;
      }
    }

    // If existing has higher totals, use those (we might not have scanned all years)
    if (existing.totalVideos > totalVideos) {
      totalVideos = existing.totalVideos;
    }
    if (existing.statistics.videosWithCode > videosWithCode) {
      videosWithCode = existing.statistics.videosWithCode;
    }
    if (existing.statistics.videosWithTranscript > videosWithTranscript) {
      videosWithTranscript = existing.statistics.videosWithTranscript;
    }
    if (existing.statistics.videosWithResources > videosWithResources) {
      videosWithResources = existing.statistics.videosWithResources;
    }
  }

  const metadata = {
    version: existing?.version || '2.0',
    lastUpdated: new Date().toISOString(),
    totalVideos,
    topics: existing?.topics || topics.map((t: any) => ({
      id: t.id,
      name: t.name,
      url: t.url,
    })),
    years: Array.from(yearsSet).sort((a, b) => parseInt(b) - parseInt(a)),
    statistics: {
      byTopic,
      byYear,
      videosWithCode,
      videosWithTranscript,
      videosWithResources,
    },
  };

  await atomicWrite(INDEX_JSON, metadata);
  console.log(`  ✓ Global metadata: ${totalVideos} total videos, ${yearsSet.size} years`);
}

async function collectAllVideoFiles(): Promise<string[]> {
  const files: string[] = [];
  try {
    const entries = await fs.readdir(VIDEOS_DIR);
    for (const entry of entries) {
      if (entry.endsWith('.json') && /^\d{4}-\d+\.json$/.test(entry)) {
        files.push(entry);
      }
    }
  } catch {
    // Directory might not exist yet
  }
  return files.sort();
}

async function generateYear(options: CliOptions): Promise<GenerateResult> {
  const year = options.year;
  const startTime = Date.now();

  // Step 1: Discover videos
  const videos = await extractVideoListForYear(year, options);

  if (videos.length === 0) {
    console.log(`  No videos found for WWDC${year}. The Apple site may not have published them yet.`);
    return {
      year,
      total: 0,
      completed: 0,
      skipped: 0,
      failed: 0,
      errors: [],
      duration: 0,
    };
  }

  // Step 2: Extract video data sequentially with rate-limit awareness
  const extractor = new SequentialExtractor(year, options);

  console.log(`  Extracting ${videos.length} videos sequentially with rate-limit handling...\n`);

  for (const video of videos) {
    await extractor.extractVideo(video.id, video.url);
  }

  process.stdout.write('\n');

  const duration = (Date.now() - startTime) / 1000;
  return {
    year,
    total: extractor['total'],
    completed: extractor['completed'],
    skipped: extractor['skipped'],
    failed: extractor['failed'],
    errors: extractor['errors'],
    duration,
  };
}

async function regenerateIndexes(options: CliOptions, years?: string[]): Promise<void> {
  console.log('\n📦 Regenerating indexes...');

  const allFiles = await collectAllVideoFiles();
  console.log(`  Found ${allFiles.length} total video files`);

  // Load topics
  const topics = await extractTopics(options);
  await atomicWrite(TOPICS_JSON, topics);

  // Generate year indexes
  const yearsToProcess = years || [
    ...new Set(allFiles.map(f => f.match(/^(\d{4})-/)?.[1]).filter(Boolean)),
  ].sort();

  for (const year of yearsToProcess) {
    if (year) {
      await generateYearIndex(year, allFiles);
    }
  }

  // Update topic indexes
  console.log('\n  Updating topic indexes...');
  const { TOPIC_ID_TO_NAME } = await import('../src/tools/wwdc/topics-extractor.js');
  for (const topic of topics) {
    const topicName = TOPIC_ID_TO_NAME[topic.id] || topic.name;
    process.stdout.write(`    ${topic.id}... `);
    await updateTopicIndex(topic.id, topicName, allFiles);
    console.log('✓');
  }

  // Update global metadata
  await updateGlobalMetadata(allFiles, topics);

  console.log('\n  ✓ All indexes regenerated');
}

async function main(): Promise<void> {
  const options = parseArgs();

  console.log('═══════════════════════════════════════════');
  console.log('  WWDC Data Generation Script');
  console.log('═══════════════════════════════════════════');
  console.log(`  Target year:   ${options.year === 'all' ? 'ALL years' : options.year}`);
  console.log(`  Skip existing: ${options.skipExisting}`);
  console.log(`  Dry run:       ${options.dryRun}`);
  console.log('═══════════════════════════════════════════\n');

  await ensureDirectories();

  if (options.year === 'all') {
    // Discover all available years from Apple's site
    const { getAvailableYears } = await import('../src/tools/wwdc/video-list-extractor.js');
    let years: string[];
    try {
      years = await getAvailableYears();
      console.log(`\nDiscovered ${years.length} years on Apple's site: ${years.join(', ')}`);
    } catch {
      console.warn('Could not fetch available years. Using default range.');
      years = ['2026', '2025', '2024', '2023', '2022', '2021', '2020',
               '2019', '2018', '2017', '2016', '2015', '2014'];
    }

    const allResults: GenerateResult[] = [];
    for (const year of years) {
      const yearOptions = { ...options, year };
      const result = await generateYear(yearOptions);
      allResults.push(result);
    }

    // Regenerate all indexes after all years are processed
    await regenerateIndexes(options, years);

    // Print summary
    console.log('\n═══════════════════════════════════════════');
    console.log('  Summary (All Years)');
    console.log('═══════════════════════════════════════════');
    let totalCompleted = 0, totalSkipped = 0, totalFailed = 0, totalDuration = 0;
    for (const r of allResults) {
      totalCompleted += r.completed;
      totalSkipped += r.skipped;
      totalFailed += r.failed;
      totalDuration += r.duration;
      const status = r.failed > 0 ? '✗' : '✓';
      console.log(`  ${status} WWDC${r.year}: ${r.completed} new, ${r.skipped} skipped, ${r.failed} failed (${Math.round(r.duration)}s)`);
    }
    console.log(`  Total: ${totalCompleted} new, ${totalSkipped} skipped, ${totalFailed} failed`);
    console.log(`  Duration: ${Math.round(totalDuration)}s`);

    if (totalFailed > 0) {
      console.log('\n  Errors:');
      for (const r of allResults) {
        for (const e of r.errors) {
          console.log(`    WWDC${r.year} ${e.videoId}: ${e.error}`);
        }
      }
    }
  } else {
    // Single year
    const result = await generateYear(options);

    if (result.completed > 0 || result.failed > 0 || options.force) {
      // Regenerate indexes to include the new year
      const allFiles = await collectAllVideoFiles();
      const years = [...new Set(allFiles.map(f => f.match(/^(\d{4})-/)?.[1]).filter(Boolean))].sort();
      await regenerateIndexes(options, years);
    }

    // Print summary
    console.log('\n═══════════════════════════════════════════');
    console.log('  Summary');
    console.log('═══════════════════════════════════════════');
    const status = result.failed > 0 ? '✗' : '✓';
    console.log(`  ${status} WWDC${result.year}: ${result.completed} new, ${result.skipped} skipped, ${result.failed} failed`);
    console.log(`  Duration: ${Math.round(result.duration)}s`);

    if (result.errors.length > 0) {
      console.log('\n  Errors:');
      for (const e of result.errors) {
        console.log(`    ${e.videoId}: ${e.error}`);
      }
    }
  }

  console.log('\n✅ Done');
}

main().catch((err) => {
  console.error('\n❌ Fatal error:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
