import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  Copy,
  Crown,
  Disc3,
  ExternalLink,
  Flame,
  Globe2,
  HeartHandshake,
  LayoutGrid,
  Link2,
  Link2Off,
  ListMusic,
  Loader2,
  MapPin,
  Music2,
  Pause,
  Play,
  Presentation,
  RefreshCw,
  Repeat2,
  Share2,
  Sparkles,
  Trophy,
  UserCheck,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import { api, HttpError } from '../api/client';
import { QrCodeBox } from '../components/QrCodeBox';
import { usePreviewAudioPlayer } from '../hooks/usePreviewAudioPlayer';
import { useSpotifyPlayer } from '../hooks/useSpotifyPlayer';
import type {
  CreateTeamPlaylistResponse,
  ExplorerArchetype,
  ExplorerPoint,
  ListeningAgeEntry,
  MemberCompatibility,
  MinutesRankingEntry,
  MixtapeEntry,
  ResolvedMixtapeItem,
  SharedItem,
  SharedTeamWrappedData,
  SoundStatusSlice,
  TeamWrappedBody,
  TeamWrappedData,
  TrackRef,
} from '../types/models';
import {
  safePreviewAudioUrl,
  safeSpotifyImageUrl,
  spotifyOpenLink,
} from '../utils/spotifyPlayback';
import {
  formatCompactNumber,
  layoutDonutSegments,
  layoutExplorerScatter,
  layoutListeningAgePoints,
  scaleLinear,
} from '../utils/teamWrappedCharts';
import {
  groupAudioTwinPins,
  MAP_HEIGHT,
  MAP_WIDTH,
  WORLD_LAND_PATHS,
} from '../utils/worldMapCoords';

type ViewMode = 'deck' | 'overview';

const SLIDES = [
  { id: 'totals', label: 'Team Totals' },
  { id: 'minutes-age', label: 'Minutes & Age' },
  { id: 'explorer-status', label: 'Explorer & Status' },
  { id: 'awards', label: 'Team Awards' },
  { id: 'world-tour', label: 'World Tour' },
  { id: 'mixtape', label: 'Office Mixtape' },
] as const;

const MIXTAPE_RESOLVE_BATCH_SIZE = 5;

const ARCHETYPE_STYLE: Record<
  ExplorerArchetype,
  { color: string; bg: string; border: string; blurb: string }
> = {
  'Obsessive Repeater': {
    color: '#FF6B2B',
    bg: 'bg-[#FF6B2B]/12',
    border: 'border-[#FF6B2B]/40',
    blurb: 'High minutes, tight rotation',
  },
  'Heavy Explorer': {
    color: '#1ED760',
    bg: 'bg-[#1ED760]/12',
    border: 'border-[#1ED760]/40',
    blurb: 'High minutes, huge catalogue',
  },
  'Endless Explorer': {
    color: '#38BDF8',
    bg: 'bg-[#38BDF8]/12',
    border: 'border-[#38BDF8]/40',
    blurb: 'Wide curiosity every session',
  },
  'Casual Tuner': {
    color: '#A855F7',
    bg: 'bg-[#A855F7]/12',
    border: 'border-[#A855F7]/40',
    blurb: 'Curated, relaxed listening',
  },
};

function EmptyChartState({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="flex min-h-[210px] flex-col items-center justify-center rounded-xl border border-dashed border-[#2A3137] bg-[#0B0D0E]/50 px-6 py-8 text-center">
      <p className="text-sm font-semibold text-[#B3BDB8]">{title}</p>
      <p className="mt-1 max-w-xs text-xs text-[#8B9690]">{detail}</p>
    </div>
  );
}

function SlideTotals({ data }: { data: TeamWrappedBody }) {
  const { totals, awards } = data;
  const superlatives = [
    awards.most_minutes
      ? {
          label: 'Most Minutes',
          nickname: awards.most_minutes.nickname,
          value: `${awards.most_minutes.value.toLocaleString()} min`,
          accent: 'text-[#1ED760]',
        }
      : null,
    awards.most_songs
      ? {
          label: 'Most Songs',
          nickname: awards.most_songs.nickname,
          value: awards.most_songs.value.toLocaleString(),
          accent: 'text-[#38BDF8]',
        }
      : null,
    awards.most_artists
      ? {
          label: 'Most Artists',
          nickname: awards.most_artists.nickname,
          value: awards.most_artists.value.toLocaleString(),
          accent: 'text-[#F5B82E]',
        }
      : null,
    awards.most_genres
      ? {
          label: 'Most Genres',
          nickname: awards.most_genres.nickname,
          value: awards.most_genres.value.toLocaleString(),
          accent: 'text-[#A855F7]',
        }
      : null,
  ].filter((item): item is NonNullable<typeof item> => item !== null);

  return (
    <section className="space-y-8" aria-label="Team Totals">
      <div className="relative overflow-hidden rounded-3xl border border-[#2A3137] bg-[#14171A] px-6 py-10 sm:px-12 sm:py-14">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-[#1ED760]/10 blur-3xl"
        />
        <div className="relative space-y-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#1ED760]/30 bg-[#1ED760]/10 px-3.5 py-1 text-xs font-bold uppercase tracking-widest text-[#1ED760]">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            Team Wrapped 2026 · {totals.member_count}{' '}
            {totals.member_count === 1 ? 'Listener' : 'Listeners'}
          </div>

          {totals.minutes_member_count > 0 ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <span className="tabular-nums-mono text-6xl font-extrabold tracking-tight text-[#1ED760] sm:text-7xl lg:text-8xl">
                  {totals.total_minutes.toLocaleString()}
                </span>
                <span className="text-2xl font-bold text-[#F5F7F5] sm:text-3xl">
                  minutes streamed
                </span>
              </div>
              <p className="text-lg text-[#B3BDB8] sm:text-xl">
                That&apos;s{' '}
                <span className="tabular-nums-mono font-bold text-[#F5B82E]">
                  {totals.total_days.toLocaleString()} days
                </span>{' '}
                (
                <span className="tabular-nums-mono font-bold text-[#F5F7F5]">
                  {totals.total_hours.toLocaleString()} hours
                </span>
                ) of non-stop music
                {totals.avg_minutes !== null && (
                  <>
                    {' '}
                    — averaging{' '}
                    <span className="tabular-nums-mono font-semibold text-[#F5F7F5]">
                      {totals.avg_minutes.toLocaleString()} min
                    </span>{' '}
                    per listener.
                  </>
                )}
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              <h2 className="text-4xl font-extrabold sm:text-5xl">
                {totals.member_count} {totals.member_count === 1 ? 'Story' : 'Stories'} Collected
              </h2>
              <p className="text-base text-[#B3BDB8]">
                No minutes listened totals were submitted yet, so explore the rest of the team&apos;s
                2026 Wrapped cards below.
              </p>
            </div>
          )}

          <div className="grid gap-4 pt-2 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-[#2A3137] bg-[#0B0D0E]/70 p-5">
              <div className="text-xs font-semibold uppercase tracking-wider text-[#8B9690]">
                Songs Discovered
              </div>
              <div className="tabular-nums-mono mt-2 text-3xl font-extrabold text-[#38BDF8]">
                {totals.total_songs_discovered !== null
                  ? totals.total_songs_discovered.toLocaleString()
                  : '—'}
              </div>
              <div className="mt-1 text-xs text-[#8B9690]">Combined unique tracks</div>
            </div>

            <div className="rounded-2xl border border-[#2A3137] bg-[#0B0D0E]/70 p-5">
              <div className="text-xs font-semibold uppercase tracking-wider text-[#8B9690]">
                Artists Explored
              </div>
              <div className="tabular-nums-mono mt-2 text-3xl font-extrabold text-[#F5B82E]">
                {totals.total_artists_discovered !== null
                  ? totals.total_artists_discovered.toLocaleString()
                  : '—'}
              </div>
              <div className="mt-1 text-xs text-[#8B9690]">Combined artists played</div>
            </div>

            <div className="rounded-2xl border border-[#2A3137] bg-[#0B0D0E]/70 p-5">
              <div className="text-xs font-semibold uppercase tracking-wider text-[#8B9690]">
                Genres Explored
              </div>
              <div className="tabular-nums-mono mt-2 text-3xl font-extrabold text-[#A855F7]">
                {totals.total_genres_explored !== null
                  ? totals.total_genres_explored.toLocaleString()
                  : '—'}
              </div>
              <div className="mt-1 text-xs text-[#8B9690]">Across the team</div>
            </div>

            <div className="rounded-2xl border border-[#2A3137] bg-[#0B0D0E]/70 p-5">
              <div className="text-xs font-semibold uppercase tracking-wider text-[#8B9690]">
                Avg Listening Age
              </div>
              <div className="tabular-nums-mono mt-2 text-3xl font-extrabold text-[#FF6B2B]">
                {totals.avg_listening_age !== null ? `${totals.avg_listening_age}` : '—'}
              </div>
              <div className="mt-1 text-xs text-[#8B9690]">
                {totals.avg_listening_age !== null ? 'Collective musical age' : 'Not submitted'}
              </div>
            </div>
          </div>
        </div>
      </div>

      {superlatives.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {superlatives.map((item) => (
            <div
              key={item.label}
              className="flex items-center justify-between rounded-2xl border border-[#2A3137] bg-[#14171A] px-5 py-4"
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold uppercase tracking-wider text-[#8B9690]">
                  {item.label}
                </div>
                <div className="truncate text-lg font-bold text-[#F5F7F5]">{item.nickname}</div>
              </div>
              <div className={`tabular-nums-mono shrink-0 text-lg font-extrabold ${item.accent}`}>
                {item.value}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function MinutesBarChart({
  entries,
  teamAvg,
}: {
  entries: MinutesRankingEntry[];
  teamAvg: number | null;
}) {
  if (entries.length === 0) {
    return (
      <EmptyChartState
        title="No listening minutes yet"
        detail="Minutes listened entries will rank the whole team here."
      />
    );
  }

  const maxMinutes = entries[0]?.minutes_listened ?? 0;
  const avgPct =
    teamAvg !== null && maxMinutes > 0
      ? Math.min(100, Math.max(0, (teamAvg / maxMinutes) * 100))
      : null;

  return (
    <div className="space-y-4">
      {teamAvg !== null && (
        <div className="flex items-center justify-between text-xs text-[#B3BDB8]">
          <span>Top listener leads the board</span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#F5B82E]/40 bg-[#F5B82E]/10 px-2.5 py-0.5 font-semibold text-[#F5B82E]">
            <span className="h-2 w-2 rounded-full bg-[#F5B82E]" aria-hidden="true" />
            Team avg: <span className="tabular-nums-mono">{teamAvg.toLocaleString()}</span> min
          </span>
        </div>
      )}

      <div className="relative space-y-3">
        {entries.map((entry, idx) => {
          const isLeader = idx === 0 && entry.minutes_listened > 0;
          const barWidth = Math.max(entry.pct_of_max, entry.minutes_listened > 0 ? 3 : 0);
          return (
            <div key={`${entry.nickname}-${idx}`} className="space-y-1">
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className={`tabular-nums-mono w-6 text-xs font-bold ${
                      isLeader ? 'text-[#1ED760]' : 'text-[#8B9690]'
                    }`}
                  >
                    #{idx + 1}
                  </span>
                  <span
                    className={`truncate font-semibold ${
                      isLeader ? 'text-[#F5F7F5]' : 'text-[#B3BDB8]'
                    }`}
                  >
                    {entry.nickname}
                  </span>
                </div>
                <span
                  className={`tabular-nums-mono shrink-0 text-sm font-bold ${
                    isLeader ? 'text-[#1ED760]' : 'text-[#F5F7F5]'
                  }`}
                >
                  {entry.minutes_listened.toLocaleString()} min
                </span>
              </div>

              <div className="relative h-6 w-full overflow-visible rounded-lg bg-[#0B0D0E]">
                <div
                  className={`h-full rounded-lg ${
                    isLeader
                      ? 'bg-[#1ED760] shadow-[0_0_24px_rgba(30,215,96,0.32)]'
                      : 'bg-[#1ED760]/45'
                  }`}
                  style={{ width: `${barWidth}%` }}
                />
                {avgPct !== null && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -bottom-1 -top-1 w-0 border-l-2 border-dashed border-[#F5B82E]/80"
                    style={{ left: `${avgPct}%` }}
                  />
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ListeningAgeSpectrum({
  entries,
  avgAge,
  youngest,
  oldest,
}: {
  entries: ListeningAgeEntry[];
  avgAge: number | null;
  youngest: ListeningAgeEntry | null;
  oldest: ListeningAgeEntry | null;
}) {
  if (entries.length === 0) {
    return (
      <EmptyChartState
        title="No listening ages submitted"
        detail="Add Spotify Wrapped Listening Age cards to plot the team spectrum."
      />
    );
  }

  const svgWidth = 520;
  const xStart = 36;
  const xEnd = svgWidth - 36;
  const { domain, points, maxStack } = layoutListeningAgePoints(entries, xStart, xEnd, 54);

  const rowGap = 42;
  const axisY = 56 + maxStack * rowGap;
  const svgHeight = axisY + 46;
  const avgX = avgAge !== null ? scaleLinear(avgAge, domain, xStart, xEnd) : null;
  const ticks = [
    Math.round(domain.min),
    Math.round((domain.min + domain.max) / 2),
    Math.round(domain.max),
  ];

  return (
    <div className="space-y-5">
      <svg
        viewBox={`0 0 ${svgWidth} ${svgHeight}`}
        role="img"
        aria-label={`Listening Age spectrum for ${entries.length} team members`}
        className="w-full overflow-visible"
      >
        <line
          x1={xStart}
          y1={axisY}
          x2={xEnd}
          y2={axisY}
          stroke="#3D474F"
          strokeWidth="2"
          strokeLinecap="round"
        />

        {ticks.map((tick, i) => {
          const tx = scaleLinear(tick, domain, xStart, xEnd);
          return (
            <g key={`${tick}-${i}`}>
              <line x1={tx} y1={axisY} x2={tx} y2={axisY + 7} stroke="#3D474F" strokeWidth="1.5" />
              <text
                x={tx}
                y={axisY + 24}
                textAnchor="middle"
                fill="#8B9690"
                fontSize="12"
                fontFamily="var(--font-mono)"
              >
                {tick}
              </text>
            </g>
          );
        })}

        {avgX !== null && avgAge !== null && (
          <g>
            <line
              x1={avgX}
              y1={16}
              x2={avgX}
              y2={axisY + 4}
              stroke="#F5B82E"
              strokeWidth="1.75"
              strokeDasharray="5 4"
            />
            <text
              x={avgX}
              y={12}
              textAnchor="middle"
              fill="#F5B82E"
              fontSize="11"
              fontWeight="700"
              fontFamily="var(--font-mono)"
            >
              AVG {avgAge}
            </text>
          </g>
        )}

        {points.map((pt, idx) => {
          const cy = axisY - 22 - pt.stackIndex * rowGap;
          const isExtreme =
            (youngest && pt.nickname === youngest.nickname) ||
            (oldest && pt.nickname === oldest.nickname);
          const fill =
            youngest && pt.nickname === youngest.nickname
              ? '#38BDF8'
              : oldest && pt.nickname === oldest.nickname
                ? '#FF6B2B'
                : '#1ED760';
          return (
            <g key={`${pt.nickname}-${idx}`}>
              <line
                x1={pt.x}
                y1={cy + 8}
                x2={pt.x}
                y2={axisY}
                stroke={fill}
                strokeOpacity="0.35"
                strokeWidth="1.5"
              />
              <circle
                cx={pt.x}
                cy={cy}
                r={isExtreme ? 8 : 6.5}
                fill={fill}
                stroke="#0B0D0E"
                strokeWidth="2"
              />
              <text
                x={pt.x}
                y={cy - 12}
                textAnchor="middle"
                fill="#F5F7F5"
                fontSize="11"
                fontWeight="600"
              >
                {pt.nickname.length > 12 ? `${pt.nickname.slice(0, 11)}…` : pt.nickname}{' '}
                <tspan fill="#B3BDB8" fontFamily="var(--font-mono)">
                  {pt.listening_age}
                </tspan>
              </text>
            </g>
          );
        })}
      </svg>

      <div className="grid gap-3 sm:grid-cols-3">
        {youngest && (
          <div className="rounded-xl border border-[#38BDF8]/30 bg-[#38BDF8]/8 p-3.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#38BDF8]">
              Youngest Soul
            </div>
            <div className="mt-1 truncate text-base font-bold text-[#F5F7F5]">
              {youngest.nickname}
            </div>
            <div className="tabular-nums-mono text-sm font-bold text-[#38BDF8]">
              {youngest.listening_age} yrs
            </div>
          </div>
        )}
        {avgAge !== null && (
          <div className="rounded-xl border border-[#F5B82E]/30 bg-[#F5B82E]/8 p-3.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#F5B82E]">
              Team Average
            </div>
            <div className="mt-1 text-base font-bold text-[#F5F7F5]">Collective Age</div>
            <div className="tabular-nums-mono text-sm font-bold text-[#F5B82E]">{avgAge} yrs</div>
          </div>
        )}
        {oldest && (
          <div className="rounded-xl border border-[#FF6B2B]/30 bg-[#FF6B2B]/8 p-3.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#FF6B2B]">
              Oldest Soul
            </div>
            <div className="mt-1 truncate text-base font-bold text-[#F5F7F5]">{oldest.nickname}</div>
            <div className="tabular-nums-mono text-sm font-bold text-[#FF6B2B]">
              {oldest.listening_age} yrs
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function SlideMinutesAndAge({ data }: { data: TeamWrappedBody }) {
  return (
    <section className="space-y-6" aria-label="Minutes Listened and Listening Age">
      <div className="space-y-1">
        <p className="text-xs font-bold uppercase tracking-widest text-[#1ED760]">
          Minutes &amp; Musical Age
        </p>
        <h2 className="text-3xl font-extrabold sm:text-4xl">
          Who lived in their headphones — and from what era?
        </h2>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="rounded-3xl border border-[#2A3137] bg-[#14171A] p-6 sm:p-8 lg:col-span-7">
          <h3 className="mb-5 text-xl font-bold">Minutes Listened</h3>
          <MinutesBarChart
            entries={data.minutes_ranking.entries}
            teamAvg={data.minutes_ranking.team_avg_minutes}
          />
        </div>

        <div className="rounded-3xl border border-[#2A3137] bg-[#14171A] p-6 sm:p-8 lg:col-span-5">
          <h3 className="mb-5 text-xl font-bold">Listening Age Spectrum</h3>
          <ListeningAgeSpectrum
            entries={data.listening_ages.entries}
            avgAge={data.listening_ages.avg_age}
            youngest={data.listening_ages.youngest}
            oldest={data.listening_ages.oldest}
          />
        </div>
      </div>
    </section>
  );
}

function ExplorerScatterChart({
  data,
}: {
  data: TeamWrappedBody['explorer_vs_repeater'];
}) {
  const [selectedNick, setSelectedNick] = useState<string | null>(
    data.points[0]?.nickname ?? null
  );

  if (data.points.length < 2) {
    return (
      <EmptyChartState
        title="Need at least 2 listeners for the quadrant map"
        detail={
          data.points.length === 1
            ? `${data.points[0].nickname} logged ${data.points[0].minutes.toLocaleString()} min across ${data.points[0].count.toLocaleString()} ${data.x_metric}. Add one more listener to compare quadrants.`
            : 'Submit Minutes Listened plus Songs or Artists Count to map Repeaters vs. Explorers.'
        }
      />
    );
  }

  const metricLabel = data.x_metric === 'songs' ? 'Unique Songs' : 'Unique Artists';
  const metricUnit = data.x_metric === 'songs' ? 'song' : 'artist';

  const svgWidth = 620;
  const svgHeight = 380;
  const plotLeft = 64;
  const plotRight = svgWidth - 24;
  const plotTop = 32;
  const plotBottom = svgHeight - 48;

  const layout = layoutExplorerScatter(
    data.points,
    data.median_count,
    data.median_minutes,
    plotLeft,
    plotRight,
    plotTop,
    plotBottom
  );

  const selectedPoint: ExplorerPoint =
    data.points.find((p) => p.nickname === selectedNick) ?? data.points[0];

  const xTicks = [
    layout.xDomain.min,
    (layout.xDomain.min + layout.xDomain.max) / 2,
    layout.xDomain.max,
  ];
  const yTicks = [
    layout.yDomain.min,
    (layout.yDomain.min + layout.yDomain.max) / 2,
    layout.yDomain.max,
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {(
          [
            'Obsessive Repeater',
            'Heavy Explorer',
            'Endless Explorer',
            'Casual Tuner',
          ] as ExplorerArchetype[]
        ).map((arch) => {
          const style = ARCHETYPE_STYLE[arch];
          return (
            <span
              key={arch}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${style.bg} ${style.border}`}
              style={{ color: style.color }}
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: style.color }}
                aria-hidden="true"
              />
              {arch}
            </span>
          );
        })}
      </div>

      <svg
        viewBox={`0 0 ${svgWidth} ${svgHeight}`}
        role="img"
        aria-label={`Explorer vs Repeater scatter plot comparing Minutes Listened against ${metricLabel}`}
        className="w-full rounded-2xl border border-[#2A3137] bg-[#0B0D0E]"
      >
        {/* Plot border */}
        <rect
          x={plotLeft}
          y={plotTop}
          width={plotRight - plotLeft}
          height={plotBottom - plotTop}
          fill="none"
          stroke="#2A3137"
          strokeWidth="1"
        />

        {/* Quadrant corner labels */}
        <text
          x={plotLeft + 10}
          y={plotTop + 18}
          fill="#FF6B2B"
          fillOpacity="0.85"
          fontSize="11"
          fontWeight="700"
        >
          OBSESSIVE REPEATERS
        </text>
        <text
          x={plotRight - 10}
          y={plotTop + 18}
          textAnchor="end"
          fill="#1ED760"
          fillOpacity="0.85"
          fontSize="11"
          fontWeight="700"
        >
          HEAVY EXPLORERS
        </text>
        <text
          x={plotLeft + 10}
          y={plotBottom - 10}
          fill="#A855F7"
          fillOpacity="0.85"
          fontSize="11"
          fontWeight="700"
        >
          CASUAL TUNERS
        </text>
        <text
          x={plotRight - 10}
          y={plotBottom - 10}
          textAnchor="end"
          fill="#38BDF8"
          fillOpacity="0.85"
          fontSize="11"
          fontWeight="700"
        >
          ENDLESS EXPLORERS
        </text>

        {/* Median crosshairs */}
        {layout.medianX !== null && (
          <line
            x1={layout.medianX}
            y1={plotTop}
            x2={layout.medianX}
            y2={plotBottom}
            stroke="#3D474F"
            strokeWidth="1.5"
            strokeDasharray="6 5"
          />
        )}
        {layout.medianY !== null && (
          <line
            x1={plotLeft}
            y1={layout.medianY}
            x2={plotRight}
            y2={layout.medianY}
            stroke="#3D474F"
            strokeWidth="1.5"
            strokeDasharray="6 5"
          />
        )}

        {/* X axis ticks */}
        {xTicks.map((val, idx) => {
          const x = scaleLinear(val, layout.xDomain, plotLeft, plotRight);
          return (
            <text
              key={`x-${idx}`}
              x={x}
              y={plotBottom + 18}
              textAnchor="middle"
              fill="#8B9690"
              fontSize="11"
              fontFamily="var(--font-mono)"
            >
              {formatCompactNumber(val)}
            </text>
          );
        })}
        <text
          x={(plotLeft + plotRight) / 2}
          y={svgHeight - 8}
          textAnchor="middle"
          fill="#B3BDB8"
          fontSize="12"
          fontWeight="600"
        >
          {metricLabel} →
        </text>

        {/* Y axis ticks */}
        {yTicks.map((val, idx) => {
          const y = scaleLinear(val, layout.yDomain, plotBottom, plotTop);
          return (
            <text
              key={`y-${idx}`}
              x={plotLeft - 10}
              y={y + 4}
              textAnchor="end"
              fill="#8B9690"
              fontSize="11"
              fontFamily="var(--font-mono)"
            >
              {formatCompactNumber(val)}
            </text>
          );
        })}
        <text
          x={18}
          y={(plotTop + plotBottom) / 2}
          textAnchor="middle"
          fill="#B3BDB8"
          fontSize="12"
          fontWeight="600"
          transform={`rotate(-90 18 ${(plotTop + plotBottom) / 2})`}
        >
          Minutes Listened →
        </text>

        {/* Points */}
        {layout.points.map(({ point, x, y, labelAlign }) => {
          const color = ARCHETYPE_STYLE[point.quadrant].color;
          const isSelected = selectedPoint.nickname === point.nickname;
          const labelX = labelAlign === 'start' ? x + 11 : x - 11;
          return (
            <g
              key={point.nickname}
              role="button"
              tabIndex={0}
              aria-label={`${point.nickname}: ${point.minutes.toLocaleString()} minutes, ${point.count.toLocaleString()} ${data.x_metric}, ${point.quadrant}`}
              className="cursor-pointer focus:outline-none"
              onMouseEnter={() => setSelectedNick(point.nickname)}
              onFocus={() => setSelectedNick(point.nickname)}
              onClick={() => setSelectedNick(point.nickname)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setSelectedNick(point.nickname);
                }
              }}
            >
              {isSelected && (
                <circle cx={x} cy={y} r="13" fill={color} fillOpacity="0.22" />
              )}
              <circle
                cx={x}
                cy={y}
                r={isSelected ? 7.5 : 6}
                fill={color}
                stroke="#0B0D0E"
                strokeWidth="2"
              />
              <text
                x={labelX}
                y={y + 4}
                textAnchor={labelAlign}
                fill={isSelected ? '#F5F7F5' : '#B3BDB8'}
                fontSize={isSelected ? '12.5' : '11.5'}
                fontWeight={isSelected ? '700' : '500'}
              >
                {point.nickname}
              </text>
            </g>
          );
        })}
      </svg>

      {selectedPoint && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#2A3137] bg-[#0B0D0E]/80 px-4 py-3 text-sm">
          <div className="flex items-center gap-2.5">
            <span
              className="h-3 w-3 rounded-full"
              style={{ backgroundColor: ARCHETYPE_STYLE[selectedPoint.quadrant].color }}
              aria-hidden="true"
            />
            <span className="font-bold text-[#F5F7F5]">{selectedPoint.nickname}</span>
            <span className="text-xs text-[#8B9690]">· {selectedPoint.quadrant}</span>
          </div>
          <div className="tabular-nums-mono flex flex-wrap items-center gap-4 text-xs text-[#B3BDB8]">
            <span>{selectedPoint.minutes.toLocaleString()} min</span>
            <span>
              {selectedPoint.count.toLocaleString()} {data.x_metric}
            </span>
            {selectedPoint.ratio_min_per_item !== null && (
              <span className="font-bold text-[#F5F7F5]">
                {selectedPoint.ratio_min_per_item} min/{metricUnit}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function SoundStatusDonut({ slices }: { slices: SoundStatusSlice[] }) {
  if (slices.length === 0) {
    return (
      <EmptyChartState
        title="No Sound Statuses yet"
        detail="Once teammates share their 2026 Sound Status card, the breakdown appears here."
      />
    );
  }

  const radius = 68;
  const total = slices.reduce((sum, s) => sum + s.count, 0);
  const { circumference, segments } = layoutDonutSegments(slices, radius);

  return (
    <div className="flex flex-col items-center gap-6">
      <div className="relative h-48 w-48">
        <svg
          viewBox="0 0 180 180"
          role="img"
          aria-label={`Sound Status breakdown across ${total} team members`}
          className="h-full w-full -rotate-90"
        >
          <circle
            cx="90"
            cy="90"
            r={radius}
            fill="none"
            stroke="#1D2226"
            strokeWidth="22"
          />
          {segments.map((seg) => (
            <circle
              key={seg.status}
              cx="90"
              cy="90"
              r={radius}
              fill="none"
              stroke={seg.color}
              strokeWidth="22"
              strokeDasharray={`${seg.dashLength} ${circumference}`}
              strokeDashoffset={seg.dashOffset}
            />
          ))}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="tabular-nums-mono text-3xl font-extrabold text-[#F5F7F5]">{total}</span>
          <span className="text-xs font-semibold uppercase tracking-wider text-[#8B9690]">
            Statuses
          </span>
        </div>
      </div>

      <div className="w-full space-y-2.5">
        {segments.map((seg) => (
          <div
            key={seg.status}
            className="rounded-xl border border-[#2A3137] bg-[#0B0D0E]/70 px-3.5 py-2.5"
          >
            <div className="flex items-center justify-between gap-2 text-sm">
              <div className="flex items-center gap-2 font-semibold text-[#F5F7F5]">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: seg.color }}
                  aria-hidden="true"
                />
                <span>{seg.status}</span>
              </div>
              <span className="tabular-nums-mono shrink-0 text-xs font-bold text-[#B3BDB8]">
                {seg.count} ({seg.pct}%)
              </span>
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {seg.nicknames.map((nick, i) => (
                <span
                  key={`${seg.status}-${nick}-${i}`}
                  className="rounded-md bg-[#1D2226] px-2 py-0.5 text-xs text-[#B3BDB8]"
                >
                  {nick}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function SlideExplorerAndStatus({ data }: { data: TeamWrappedBody }) {
  return (
    <section className="space-y-6" aria-label="Explorer vs Repeater and Sound Status">
      <div className="space-y-1">
        <p className="text-xs font-bold uppercase tracking-widest text-[#38BDF8]">
          Listening Personalities
        </p>
        <h2 className="text-3xl font-extrabold sm:text-4xl">
          Explorer vs. Repeater &amp; Sound Status
        </h2>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="rounded-3xl border border-[#2A3137] bg-[#14171A] p-6 sm:p-8 lg:col-span-7">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h3 className="text-xl font-bold">Explorer vs. Repeater Map</h3>
            <span className="inline-flex items-center gap-1.5 text-xs text-[#8B9690]">
              <Compass className="h-3.5 w-3.5" aria-hidden="true" />
              Hover or tap any dot
            </span>
          </div>
          <ExplorerScatterChart data={data.explorer_vs_repeater} />
        </div>

        <div className="rounded-3xl border border-[#2A3137] bg-[#14171A] p-6 sm:p-8 lg:col-span-5">
          <h3 className="mb-5 text-xl font-bold">2026 Sound Status</h3>
          <SoundStatusDonut slices={data.sound_statuses} />
        </div>
      </div>
    </section>
  );
}

function SharedLeaderboard({
  title,
  items,
  accent,
  emptyTitle,
  emptyDetail,
}: {
  title: string;
  items: SharedItem[];
  accent: string;
  emptyTitle: string;
  emptyDetail: string;
}) {
  if (items.length === 0) {
    return (
      <div className="rounded-3xl border border-[#2A3137] bg-[#14171A] p-6">
        <h3 className="mb-4 text-xl font-bold">{title}</h3>
        <EmptyChartState title={emptyTitle} detail={emptyDetail} />
      </div>
    );
  }

  const maxCount = items[0]?.count ?? 1;

  return (
    <div className="rounded-3xl border border-[#2A3137] bg-[#14171A] p-6">
      <h3 className="mb-4 text-xl font-bold">{title}</h3>
      <div className="space-y-3.5">
        {items.map((item, idx) => {
          const width = Math.max(12, Math.round((item.count / Math.max(1, maxCount)) * 100));
          return (
            <div key={`${item.name}-${idx}`} className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="tabular-nums-mono text-xs font-bold text-[#8B9690]">
                    #{idx + 1}
                  </span>
                  <span className="truncate font-bold text-[#F5F7F5]">{item.name}</span>
                </div>
                <span className="tabular-nums-mono shrink-0 text-xs font-bold text-[#B3BDB8]">
                  {item.count} {item.count === 1 ? 'listener' : 'listeners'}
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#0B0D0E]">
                <div
                  className="h-full rounded-full"
                  style={{ width: `${width}%`, backgroundColor: accent }}
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {item.nicknames.map((nick, i) => (
                  <span
                    key={`${item.name}-${nick}-${i}`}
                    className="rounded-md bg-[#1D2226] px-2 py-0.5 text-xs text-[#B3BDB8]"
                  >
                    {nick}
                  </span>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function SharedAnthemsSpotlight({
  sharedSongs,
  sharedAlbums,
  memberCount,
}: {
  sharedSongs: SharedItem[];
  sharedAlbums: SharedItem[];
  memberCount: number;
}) {
  const hasAny = sharedSongs.length > 0 || sharedAlbums.length > 0;

  return (
    <div className="rounded-3xl border border-[#1ED760]/25 bg-[#14171A] p-6 sm:p-8 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#1ED760]">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            Shared Anthems Spotlight
          </div>
          <h3 className="text-xl font-bold text-[#F5F7F5]">
            Songs &amp; albums multiple teammates independently picked
          </h3>
        </div>
        {hasAny && (
          <span className="tabular-nums-mono rounded-full border border-[#1ED760]/35 bg-[#1ED760]/10 px-3 py-1 text-xs font-bold text-[#1ED760]">
            {sharedSongs.length} {sharedSongs.length === 1 ? 'song' : 'songs'} ·{' '}
            {sharedAlbums.length} {sharedAlbums.length === 1 ? 'album' : 'albums'}
          </span>
        )}
      </div>

      {!hasAny ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#1ED760]/30 bg-[#0B0D0E]/70 px-6 py-8 text-center">
          <Disc3 className="h-8 w-8 text-[#1ED760]" aria-hidden="true" />
          <p className="mt-3 text-lg font-extrabold text-[#F5F7F5]">
            {memberCount >= 2
              ? '100% Unique Taste — zero duplicate Top 5 songs or #1 albums!'
              : 'Waiting for more teammates to spot shared anthems'}
          </p>
          <p className="mt-1 max-w-md text-sm text-[#B3BDB8]">
            {memberCount >= 2
              ? 'Every single listener brought completely different Top 5 tracks and #1 albums to 2026.'
              : 'Once at least 2 teammates submit their Top 5 songs and #1 album, shared picks appear here.'}
          </p>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-[#8B9690]">
              <span>Shared Top 5 Songs</span>
              <span className="tabular-nums-mono text-[#1ED760]">{sharedSongs.length}</span>
            </div>
            {sharedSongs.length === 0 ? (
              <p className="rounded-2xl border border-[#2A3137] bg-[#0B0D0E]/60 p-4 text-sm text-[#8B9690]">
                100% unique Top 5 songs — no two teammates picked the exact same track.
              </p>
            ) : (
              <div className="space-y-2.5">
                {sharedSongs.map((item, idx) => (
                  <div
                    key={`shared-song-${item.name}-${idx}`}
                    className="rounded-2xl border border-[#2A3137] bg-[#0B0D0E]/75 p-4 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <Music2 className="h-4 w-4 shrink-0 text-[#1ED760]" aria-hidden="true" />
                        <span className="truncate font-bold text-[#F5F7F5]">{item.name}</span>
                      </div>
                      <span className="tabular-nums-mono shrink-0 rounded-full bg-[#1ED760]/15 px-2.5 py-0.5 text-xs font-bold text-[#1ED760]">
                        {item.count} listeners
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {item.nicknames.map((nick, i) => (
                        <span
                          key={`${item.name}-${nick}-${i}`}
                          className="rounded-md bg-[#1D2226] px-2 py-0.5 text-xs text-[#B3BDB8]"
                        >
                          {nick}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-[#8B9690]">
              <span>Shared #1 Albums</span>
              <span className="tabular-nums-mono text-[#F5B82E]">{sharedAlbums.length}</span>
            </div>
            {sharedAlbums.length === 0 ? (
              <p className="rounded-2xl border border-[#2A3137] bg-[#0B0D0E]/60 p-4 text-sm text-[#8B9690]">
                Every teammate crowned a different #1 album this year.
              </p>
            ) : (
              <div className="space-y-2.5">
                {sharedAlbums.map((item, idx) => (
                  <div
                    key={`shared-album-${item.name}-${idx}`}
                    className="rounded-2xl border border-[#2A3137] bg-[#0B0D0E]/75 p-4 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <Disc3 className="h-4 w-4 shrink-0 text-[#F5B82E]" aria-hidden="true" />
                        <span className="truncate font-bold text-[#F5F7F5]">{item.name}</span>
                      </div>
                      <span className="tabular-nums-mono shrink-0 rounded-full bg-[#F5B82E]/15 px-2.5 py-0.5 text-xs font-bold text-[#F5B82E]">
                        {item.count} listeners
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {item.nicknames.map((nick, i) => (
                        <span
                          key={`${item.name}-${nick}-${i}`}
                          className="rounded-md bg-[#1D2226] px-2 py-0.5 text-xs text-[#B3BDB8]"
                        >
                          {nick}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function TasteCompatibilityExplorer({
  compatibilities,
  defaultNickname,
}: {
  compatibilities: MemberCompatibility[];
  defaultNickname?: string;
}) {
  const initialNick =
    (defaultNickname && compatibilities.some((c) => c.nickname === defaultNickname)
      ? defaultNickname
      : compatibilities[0]?.nickname) ?? '';
  const [selectedNick, setSelectedNick] = useState<string>(initialNick);

  useEffect(() => {
    if (!compatibilities.some((c) => c.nickname === selectedNick)) {
      setSelectedNick(initialNick);
    }
  }, [compatibilities, initialNick, selectedNick]);

  if (compatibilities.length < 2) {
    return null;
  }

  const active =
    compatibilities.find((c) => c.nickname === selectedNick) ?? compatibilities[0];
  const closest = active.closest_match;
  const opposite = active.biggest_opposite;
  const runnerUps = active.top_matches.slice(1);

  return (
    <div className="rounded-3xl border border-[#2A3137] bg-[#14171A] p-6 sm:p-8 space-y-6">
      <div className="space-y-1">
        <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#38BDF8]">
          <UserCheck className="h-4 w-4" aria-hidden="true" />
          Interactive Taste Compatibility
        </div>
        <h3 className="text-xl font-bold text-[#F5F7F5]">
          Pick a teammate to see their musical twin &amp; biggest opposite
        </h3>
      </div>

      <div
        className="flex flex-wrap gap-2"
        role="group"
        aria-label="Select a teammate to inspect taste compatibility"
      >
        {compatibilities.map((entry) => {
          const isSelected = entry.nickname === active.nickname;
          return (
            <button
              key={entry.nickname}
              type="button"
              aria-pressed={isSelected}
              onClick={() => setSelectedNick(entry.nickname)}
              className={`rounded-full border px-3.5 py-1.5 text-xs font-bold transition-colors ${
                isSelected
                  ? 'border-[#1ED760] bg-[#1ED760] text-[#071A0D]'
                  : 'border-[#2A3137] bg-[#0B0D0E] text-[#B3BDB8] hover:border-[#3D474F] hover:text-[#F5F7F5]'
              }`}
            >
              {entry.nickname}
            </button>
          );
        })}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Closest Musical Twin */}
        <div className="rounded-2xl border border-[#1ED760]/30 bg-[#0B0D0E]/80 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[#1ED760]">
              {active.nickname}&apos;s Closest Musical Twin
            </span>
            {closest && (
              <span className="tabular-nums-mono rounded-full bg-[#1ED760]/15 px-2.5 py-0.5 text-xs font-bold text-[#1ED760]">
                Score {closest.score}
              </span>
            )}
          </div>

          {closest ? (
            <>
              <div className="text-2xl font-extrabold text-[#F5F7F5]">{closest.partner}</div>
              <div className="flex flex-wrap gap-2">
                {closest.shared_songs.map((song) => (
                  <span
                    key={`twin-song-${song}`}
                    className="rounded-full border border-[#1ED760]/40 bg-[#1ED760]/12 px-2.5 py-0.5 text-xs font-semibold text-[#1ED760]"
                  >
                    Song: {song}
                  </span>
                ))}
                {closest.shared_artists.map((artist) => (
                  <span
                    key={`twin-artist-${artist}`}
                    className="rounded-full border border-[#38BDF8]/40 bg-[#38BDF8]/12 px-2.5 py-0.5 text-xs font-semibold text-[#38BDF8]"
                  >
                    Artist: {artist}
                  </span>
                ))}
                {closest.shared_album && (
                  <span className="rounded-full border border-[#F5B82E]/40 bg-[#F5B82E]/12 px-2.5 py-0.5 text-xs font-semibold text-[#F5B82E]">
                    Album: {closest.shared_album}
                  </span>
                )}
                {closest.shared_genres.map((genre) => (
                  <span
                    key={`twin-genre-${genre}`}
                    className="rounded-full border border-[#A855F7]/40 bg-[#A855F7]/12 px-2.5 py-0.5 text-xs font-semibold text-[#A855F7]"
                  >
                    Genre: {genre}
                  </span>
                ))}
              </div>

              {runnerUps.length > 0 && (
                <div className="border-t border-[#2A3137] pt-3 space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#8B9690]">
                    Also vibing with
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {runnerUps.map((match) => (
                      <button
                        key={match.partner}
                        type="button"
                        onClick={() => setSelectedNick(match.partner)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#2A3137] bg-[#14171A] px-2.5 py-1 text-xs font-semibold text-[#B3BDB8] hover:border-[#3D474F] hover:text-[#F5F7F5]"
                      >
                        <span>{match.partner}</span>
                        <span className="tabular-nums-mono text-[11px] text-[#1ED760]">
                          ({match.score})
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <p className="text-sm text-[#B3BDB8]">
              Zero overlapping artists, songs, genres, or albums with anyone else on the team — a
              true sonic original!
            </p>
          )}
        </div>

        {/* Biggest Musical Opposite */}
        <div className="rounded-2xl border border-[#FF6B2B]/30 bg-[#0B0D0E]/80 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[#FF6B2B]">
              {active.nickname}&apos;s Biggest Musical Opposite
            </span>
            {opposite && (
              <span className="tabular-nums-mono rounded-full bg-[#FF6B2B]/15 px-2.5 py-0.5 text-xs font-bold text-[#FF6B2B]">
                {opposite.score === 0 ? '0 overlap' : `Score ${opposite.score}`}
              </span>
            )}
          </div>

          {opposite ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="text-2xl font-extrabold text-[#F5F7F5]">{opposite.partner}</span>
                <button
                  type="button"
                  onClick={() => setSelectedNick(opposite.partner)}
                  className="text-xs font-semibold text-[#8B9690] hover:text-[#F5F7F5]"
                >
                  Inspect →
                </button>
              </div>
              <p className="text-xs text-[#B3BDB8]">
                {opposite.score === 0
                  ? 'Completely different musical worlds — zero shared picks.'
                  : 'Lowest shared taste score across the team.'}
              </p>
              {(opposite.partner_sample_artists.length > 0 ||
                opposite.partner_sample_genres.length > 0) && (
                <div className="space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#8B9690]">
                    {opposite.partner}&apos;s contrasting picks
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {opposite.partner_sample_artists.map((artist) => (
                      <span
                        key={`opp-artist-${artist}`}
                        className="rounded-full border border-[#FF6B2B]/35 bg-[#FF6B2B]/10 px-2.5 py-0.5 text-xs font-semibold text-[#F5F7F5]"
                      >
                        {artist}
                      </span>
                    ))}
                    {opposite.partner_sample_genres.map((genre) => (
                      <span
                        key={`opp-genre-${genre}`}
                        className="rounded-full border border-[#2A3137] bg-[#14171A] px-2.5 py-0.5 text-xs font-semibold text-[#B3BDB8]"
                      >
                        {genre}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <p className="text-sm text-[#8B9690]">
              Add one more teammate to compare musical opposites beyond your Closest Twin.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function SlideAwards({ data }: { data: TeamWrappedBody }) {
  const { awards } = data;

  return (
    <section className="space-y-6" aria-label="Team Awards and Shared Taste">
      <div className="space-y-1">
        <p className="text-xs font-bold uppercase tracking-widest text-[#F5B82E]">
          Team Awards &amp; Shared Taste
        </p>
        <h2 className="text-3xl font-extrabold sm:text-4xl">
          Soulmates, superfans, and the unofficial team soundtrack
        </h2>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <SharedLeaderboard
          title="Unofficial Team Top Artists"
          items={awards.team_top_artists}
          accent="#1ED760"
          emptyTitle="No top artists submitted"
          emptyDetail="Top 5 artist picks will reveal the team's #1 artist here."
        />
        <SharedLeaderboard
          title="Team Top Genres"
          items={awards.team_top_genres}
          accent="#A855F7"
          emptyTitle="No top genres submitted"
          emptyDetail="Top genre picks will reveal the shared team sound here."
        />
      </div>

      <SharedAnthemsSpotlight
        sharedSongs={awards.shared_songs}
        sharedAlbums={awards.shared_albums}
        memberCount={data.totals.member_count}
      />

      <TasteCompatibilityExplorer
        compatibilities={data.member_compatibilities}
        defaultNickname={awards.musical_soulmates?.pair[0]}
      />

      <div className="grid gap-6 md:grid-cols-2">
        {/* Musical Soulmates */}
        <div className="rounded-3xl border border-[#1ED760]/30 bg-[#14171A] p-6">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#1ED760]">
              <HeartHandshake className="h-4 w-4" aria-hidden="true" />
              Musical Soulmates
            </div>
            {awards.musical_soulmates && (
              <span className="tabular-nums-mono rounded-full bg-[#1ED760]/15 px-2.5 py-0.5 text-xs font-bold text-[#1ED760]">
                Match score {awards.musical_soulmates.score}
              </span>
            )}
          </div>
          {awards.musical_soulmates ? (
            <div className="mt-4 space-y-4">
              <div className="text-2xl font-extrabold text-[#F5F7F5]">
                {awards.musical_soulmates.pair[0]}{' '}
                <span className="text-[#1ED760]">&amp;</span>{' '}
                {awards.musical_soulmates.pair[1]}
              </div>
              <div className="flex flex-wrap gap-2">
                {awards.musical_soulmates.shared_songs.map((song) => (
                  <span
                    key={`song-${song}`}
                    className="rounded-full border border-[#1ED760]/40 bg-[#1ED760]/12 px-3 py-1 text-xs font-semibold text-[#1ED760]"
                  >
                    Song: {song}
                  </span>
                ))}
                {awards.musical_soulmates.shared_artists.map((artist) => (
                  <span
                    key={`artist-${artist}`}
                    className="rounded-full border border-[#38BDF8]/40 bg-[#38BDF8]/12 px-3 py-1 text-xs font-semibold text-[#38BDF8]"
                  >
                    Artist: {artist}
                  </span>
                ))}
                {awards.musical_soulmates.shared_album && (
                  <span className="rounded-full border border-[#F5B82E]/40 bg-[#F5B82E]/12 px-3 py-1 text-xs font-semibold text-[#F5B82E]">
                    Album: {awards.musical_soulmates.shared_album}
                  </span>
                )}
                {awards.musical_soulmates.shared_genres.map((genre) => (
                  <span
                    key={`genre-${genre}`}
                    className="rounded-full border border-[#A855F7]/40 bg-[#A855F7]/12 px-3 py-1 text-xs font-semibold text-[#A855F7]"
                  >
                    Genre: {genre}
                  </span>
                ))}
              </div>
            </div>
          ) : (
            <p className="mt-4 text-sm text-[#8B9690]">
              No overlapping artists, songs, genres, or albums found between pairs yet.
            </p>
          )}
        </div>

        {/* Lone Wolf */}
        <div className="rounded-3xl border border-[#A855F7]/30 bg-[#14171A] p-6">
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#A855F7]">
            <Flame className="h-4 w-4" aria-hidden="true" />
            Lone Wolf
          </div>
          {awards.lone_wolf ? (
            <div className="mt-4 space-y-3">
              <div className="text-2xl font-extrabold text-[#F5F7F5]">
                {awards.lone_wolf.nickname}
              </div>
              <p className="text-sm text-[#B3BDB8]">
                {awards.lone_wolf.total_shared_items === 0
                  ? 'Zero overlap with the rest of the team — completely in their own sonic universe.'
                  : `Only ${awards.lone_wolf.total_shared_items} shared ${
                      awards.lone_wolf.total_shared_items === 1 ? 'pick' : 'picks'
                    } with the rest of the team.`}
              </p>
              {awards.lone_wolf.unique_sample.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {awards.lone_wolf.unique_sample.map((item) => (
                    <span
                      key={item}
                      className="rounded-full border border-[#A855F7]/35 bg-[#A855F7]/12 px-3 py-1 text-xs font-semibold text-[#F5F7F5]"
                    >
                      {item}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <p className="mt-4 text-sm text-[#8B9690]">
              Unlocks once at least 3 teammates submit 2 or more top artists, songs, or genres.
            </p>
          )}
        </div>

        {/* Biggest Superfan */}
        <div className="rounded-3xl border border-[#F5B82E]/30 bg-[#14171A] p-6">
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#F5B82E]">
            <Crown className="h-4 w-4" aria-hidden="true" />
            Biggest Superfan
          </div>
          {awards.biggest_superfan ? (
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {awards.biggest_superfan.by_global_rank && (
                <div className="rounded-2xl border border-[#2A3137] bg-[#0B0D0E]/70 p-4">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#8B9690]">
                    Best Global Fan Rank
                  </div>
                  <div className="tabular-nums-mono mt-1 text-2xl font-extrabold text-[#F5B82E]">
                    #{awards.biggest_superfan.by_global_rank.global_fan_rank?.toLocaleString()}
                  </div>
                  <div className="mt-1 font-bold text-[#F5F7F5]">
                    {awards.biggest_superfan.by_global_rank.nickname}
                  </div>
                  <div className="mt-0.5 text-xs text-[#B3BDB8]">
                    {awards.biggest_superfan.by_global_rank.artist ?? 'Top Artist'}
                    {awards.biggest_superfan.by_global_rank.rank_pct !== null && (
                      <> · Top {awards.biggest_superfan.by_global_rank.rank_pct}%</>
                    )}
                  </div>
                </div>
              )}
              {awards.biggest_superfan.by_listening_power && (
                <div className="rounded-2xl border border-[#2A3137] bg-[#0B0D0E]/70 p-4">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#8B9690]">
                    Highest Listening Power
                  </div>
                  <div className="tabular-nums-mono mt-1 text-2xl font-extrabold text-[#1ED760]">
                    {awards.biggest_superfan.by_listening_power.listening_power?.toLocaleString()}
                  </div>
                  <div className="mt-1 font-bold text-[#F5F7F5]">
                    {awards.biggest_superfan.by_listening_power.nickname}
                  </div>
                  <div className="mt-0.5 text-xs text-[#B3BDB8]">
                    {awards.biggest_superfan.by_listening_power.artist ?? 'Top Artist'}
                    {awards.biggest_superfan.by_listening_power.global_fan_rank !== null && (
                      <>
                        {' '}
                        · Global #
                        {awards.biggest_superfan.by_listening_power.global_fan_rank.toLocaleString()}
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <p className="mt-4 text-sm text-[#8B9690]">
              Submit Global Fan # or Listening Power to crown the team&apos;s biggest superfan.
            </p>
          )}
        </div>

        {/* Most Obsessed Loop */}
        <div className="rounded-3xl border border-[#FF6B2B]/30 bg-[#14171A] p-6">
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#FF6B2B]">
            <Repeat2 className="h-4 w-4" aria-hidden="true" />
            Most Obsessed Loop
          </div>
          {awards.most_obsessed_loop ? (
            <div className="mt-4 space-y-2">
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="tabular-nums-mono text-4xl font-extrabold text-[#FF6B2B]">
                  {awards.most_obsessed_loop.play_count.toLocaleString()}
                </span>
                <span className="text-base font-bold text-[#B3BDB8]">streams of one track</span>
              </div>
              <div className="text-xl font-extrabold text-[#F5F7F5]">
                {awards.most_obsessed_loop.nickname}
              </div>
              {awards.most_obsessed_loop.song && (
                <div className="inline-flex items-center gap-2 rounded-xl bg-[#0B0D0E]/75 px-3 py-1.5 text-sm text-[#B3BDB8]">
                  <Music2 className="h-4 w-4 shrink-0 text-[#FF6B2B]" aria-hidden="true" />
                  <span>{awards.most_obsessed_loop.song}</span>
                </div>
              )}
            </div>
          ) : (
            <p className="mt-4 text-sm text-[#8B9690]">
              Submit #1 Song Play Count to see who wore out the repeat button.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

function AudioTwinWorldMap({
  audioTwins,
}: {
  audioTwins: TeamWrappedBody['locations']['audio_twins'];
}) {
  const { pins, unmapped } = useMemo(() => groupAudioTwinPins(audioTwins), [audioTwins]);
  const [selectedId, setSelectedId] = useState<string | null>(pins[0]?.id ?? null);

  useEffect(() => {
    if (pins.length === 0) {
      setSelectedId(null);
    } else if (!pins.some((p) => p.id === selectedId)) {
      setSelectedId(pins[0].id);
    }
  }, [pins, selectedId]);

  const activePin = pins.find((p) => p.id === selectedId) ?? pins[0] ?? null;
  const horizontalGridYs = [80, 160, 240, 320, 400];
  const verticalGridXs = [125, 250, 375, 500, 625, 750, 875];
  // Equator sits at lat = 0 on the [-60, 85] projection => (85 / 145) * MAP_HEIGHT
  const equatorY = Math.round((85 / 145) * MAP_HEIGHT);

  return (
    <div className="space-y-5">
      {pins.length > 0 && (
        <div className="space-y-4">
          <div className="relative overflow-hidden rounded-2xl border border-[#2A3137] bg-[#0B0D0E]">
            <svg
              viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
              role="img"
              aria-label={`Audio Twin World Map plotting ${pins.length} ${
                pins.length === 1 ? 'location' : 'locations'
              } across the globe`}
              className="block h-auto w-full"
            >
              {/* Subtle graticule */}
              {horizontalGridYs.map((y) => (
                <line
                  key={`lat-${y}`}
                  x1={0}
                  y1={y}
                  x2={MAP_WIDTH}
                  y2={y}
                  stroke="#151B1F"
                  strokeWidth="1"
                />
              ))}
              {verticalGridXs.map((x) => (
                <line
                  key={`lon-${x}`}
                  x1={x}
                  y1={0}
                  x2={x}
                  y2={MAP_HEIGHT}
                  stroke="#151B1F"
                  strokeWidth="1"
                />
              ))}
              <line
                x1={0}
                y1={equatorY}
                x2={MAP_WIDTH}
                y2={equatorY}
                stroke="#1F2930"
                strokeWidth="1"
                strokeDasharray="6 6"
              />

              {/* Dark-mode vector landmasses */}
              <g>
                {WORLD_LAND_PATHS.map((pathD, idx) => (
                  <path
                    key={`land-${idx}`}
                    d={pathD}
                    fill="#1B2329"
                    stroke="#2E3B44"
                    strokeWidth="0.95"
                    strokeLinejoin="round"
                  />
                ))}
              </g>

              {/* Glowing Audio Twin pins */}
              {pins.map((pin) => {
                const isSelected = activePin?.id === pin.id;
                const count = pin.entries.length;
                const pinColor = isSelected ? '#1ED760' : '#38BDF8';
                const showLabel = isSelected || pins.length <= 8;
                const nearRightEdge = pin.x > MAP_WIDTH - 150;
                const labelX = nearRightEdge ? pin.x - 14 : pin.x + 14;
                const textAnchor = nearRightEdge ? 'end' : 'start';
                const labelY = pin.y < 28 ? pin.y + 18 : pin.y - 10;

                return (
                  <g
                    key={pin.id}
                    role="button"
                    tabIndex={0}
                    aria-label={`${pin.label}: ${pin.entries
                      .map((e) => e.nickname)
                      .join(', ')}`}
                    className="cursor-pointer focus:outline-none"
                    onMouseEnter={() => setSelectedId(pin.id)}
                    onFocus={() => setSelectedId(pin.id)}
                    onClick={() => setSelectedId(pin.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedId(pin.id);
                      }
                    }}
                  >
                    <circle
                      cx={pin.x}
                      cy={pin.y}
                      r={isSelected ? 19 : 13}
                      fill={pinColor}
                      fillOpacity={isSelected ? 0.24 : 0.16}
                    />
                    <circle
                      cx={pin.x}
                      cy={pin.y}
                      r={isSelected ? 10 : 7.5}
                      fill={pinColor}
                      stroke="#0B0D0E"
                      strokeWidth="2.2"
                    />
                    {count > 1 && (
                      <text
                        x={pin.x}
                        y={pin.y + 3.5}
                        textAnchor="middle"
                        fill="#071A0D"
                        fontSize="10"
                        fontWeight="800"
                        fontFamily="var(--font-mono)"
                      >
                        {count}
                      </text>
                    )}
                    {showLabel && (
                      <text
                        x={labelX}
                        y={labelY}
                        textAnchor={textAnchor}
                        fill={isSelected ? '#F5F7F5' : '#B3BDB8'}
                        fontSize={isSelected ? '13' : '11.5'}
                        fontWeight={isSelected ? '700' : '600'}
                        paintOrder="stroke"
                        stroke="#0B0D0E"
                        strokeWidth="3.5"
                        strokeLinejoin="round"
                      >
                        {pin.label}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Active pin callout card */}
          {activePin && (
            <div className="rounded-2xl border border-[#1ED760]/35 bg-[#0B0D0E]/85 p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 rounded-full bg-[#1ED760]"
                    aria-hidden="true"
                  />
                  <span className="text-lg font-extrabold text-[#F5F7F5]">
                    {activePin.label}
                  </span>
                </div>
                <span className="tabular-nums-mono rounded-full bg-[#1ED760]/15 px-2.5 py-0.5 text-xs font-bold text-[#1ED760]">
                  {activePin.entries.length}{' '}
                  {activePin.entries.length === 1 ? 'audio twin' : 'audio twins'}
                </span>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {activePin.entries.map((entry, idx) => (
                  <div
                    key={`${activePin.id}-${entry.nickname}-${idx}`}
                    className="rounded-xl border border-[#2A3137] bg-[#14171A] p-3.5 space-y-1.5"
                  >
                    <div className="text-sm font-bold text-[#F5F7F5]">
                      {entry.nickname}&apos;s Audio Twin
                    </div>
                    {entry.gift_song ? (
                      <div className="flex items-start gap-2 text-xs text-[#B3BDB8]">
                        <Music2
                          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#F5B82E]"
                          aria-hidden="true"
                        />
                        <span>Gifted: {entry.gift_song}</span>
                      </div>
                    ) : (
                      <div className="text-xs text-[#8B9690]">No gifted song submitted</div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Quick pin switcher pills */}
          {pins.length > 1 && (
            <div
              className="flex flex-wrap gap-2"
              role="group"
              aria-label="Audio Twin map destinations"
            >
              {pins.map((pin) => {
                const isSelected = activePin?.id === pin.id;
                return (
                  <button
                    key={`pill-${pin.id}`}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setSelectedId(pin.id)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                      isSelected
                        ? 'border-[#1ED760] bg-[#1ED760]/15 text-[#1ED760]'
                        : 'border-[#2A3137] bg-[#0B0D0E] text-[#B3BDB8] hover:border-[#3D474F] hover:text-[#F5F7F5]'
                    }`}
                  >
                    <span>{pin.label}</span>
                    {pin.entries.length > 1 && (
                      <span className="tabular-nums-mono text-[11px] opacity-80">
                        ×{pin.entries.length}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Fallback list for unmapped / custom locations so nobody is ever dropped */}
      {unmapped.length > 0 && (
        <div className="space-y-3 border-t border-[#2A3137] pt-4">
          <div className="text-xs font-bold uppercase tracking-wider text-[#8B9690]">
            {pins.length > 0 ? 'Other / Custom Twin Locations' : 'Audio Twin Destinations'}
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {unmapped.map((twin, idx) => (
              <div
                key={`unmapped-${twin.nickname}-${twin.location}-${idx}`}
                className="rounded-2xl border border-[#2A3137] bg-[#0B0D0E]/75 p-4 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-[#38BDF8]">{twin.location}</span>
                  <span className="rounded-md bg-[#1D2226] px-2 py-0.5 text-xs font-semibold text-[#F5F7F5]">
                    {twin.nickname}
                  </span>
                </div>
                {twin.gift_song && (
                  <div className="flex items-center gap-2 text-xs text-[#B3BDB8]">
                    <Music2 className="h-3.5 w-3.5 shrink-0 text-[#F5B82E]" aria-hidden="true" />
                    <span>Gifted: {twin.gift_song}</span>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function SlideWorldTour({ data }: { data: TeamWrappedBody }) {
  const { listening_places, audio_twins } = data.locations;
  const hasAny = listening_places.length > 0 || audio_twins.length > 0;

  return (
    <section className="space-y-6" aria-label="Team World Tour">
      <div className="space-y-1">
        <p className="text-xs font-bold uppercase tracking-widest text-[#FF6B2B]">
          Team World Tour
        </p>
        <h2 className="text-3xl font-extrabold sm:text-4xl">
          Audio Twin World Map &amp; Listening Places
        </h2>
      </div>

      {!hasAny ? (
        <div className="rounded-3xl border border-[#2A3137] bg-[#14171A] p-8">
          <EmptyChartState
            title="No locations submitted yet"
            detail="Listening Place and Audio Twin cards from Wrapped 2026 will populate the team's world tour wall."
          />
        </div>
      ) : (
        <div className="space-y-6">
          <div className="rounded-3xl border border-[#2A3137] bg-[#14171A] p-6 sm:p-8 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Globe2 className="h-5 w-5 text-[#38BDF8]" aria-hidden="true" />
                <h3 className="text-xl font-bold">Audio Twin World Map</h3>
              </div>
              <span className="tabular-nums-mono text-xs font-bold text-[#8B9690]">
                {audio_twins.length} {audio_twins.length === 1 ? 'twin' : 'twins'} · Hover or click
                any pin
              </span>
            </div>

            {audio_twins.length === 0 ? (
              <EmptyChartState
                title="No Audio Twins logged"
                detail="Teammates' Audio Twin cities and gifted songs will pin onto the world map here."
              />
            ) : (
              <AudioTwinWorldMap audioTwins={audio_twins} />
            )}
          </div>

          <div className="rounded-3xl border border-[#2A3137] bg-[#14171A] p-6 sm:p-8 space-y-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MapPin className="h-5 w-5 text-[#1ED760]" aria-hidden="true" />
                <h3 className="text-xl font-bold">Listening Places</h3>
              </div>
              <span className="tabular-nums-mono text-xs font-bold text-[#8B9690]">
                {listening_places.length}{' '}
                {listening_places.length === 1 ? 'destination' : 'destinations'}
              </span>
            </div>

            {listening_places.length === 0 ? (
              <EmptyChartState
                title="No Listening Places logged"
                detail="Teammates' Listening Place cards appear here."
              />
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {listening_places.map((group) => (
                  <div
                    key={group.location}
                    className="rounded-2xl border border-[#2A3137] bg-[#0B0D0E]/75 p-4 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-bold text-[#F5F7F5]">{group.location}</span>
                      <span className="tabular-nums-mono shrink-0 rounded-full bg-[#1ED760]/15 px-2 py-0.5 text-xs font-bold text-[#1ED760]">
                        {group.nicknames.length}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {group.nicknames.map((nick, i) => (
                        <span
                          key={`${group.location}-${nick}-${i}`}
                          className="rounded-md bg-[#1D2226] px-2 py-0.5 text-xs text-[#B3BDB8]"
                        >
                          {nick}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

interface MixtapeSectionProps {
  quizId?: string;
  quizTitle: string;
  entries: MixtapeEntry[];
  resolvedBySubId: Record<string, ResolvedMixtapeItem>;
  resolvingProgress?: { done: number; total: number } | null;
  rateLimited?: boolean;
  spotifyConnected?: boolean;
  spotifyConfigured?: boolean;
  player?: ReturnType<typeof useSpotifyPlayer>;
  activeTrackUri?: string | null;
  onSelectTrack?: (uri: string) => void;
  previewPlayer?: ReturnType<typeof usePreviewAudioPlayer>;
  activePreviewEntryId?: string | null;
  previewBusyEntryId?: string | null;
  previewNotice?: string;
  onSelectPreviewEntry?: (entry: MixtapeEntry, track: TrackRef | null) => void;
  readOnly?: boolean;
}

function SlideOfficeMixtape({
  quizId,
  quizTitle,
  entries,
  resolvedBySubId,
  resolvingProgress = null,
  rateLimited = false,
  spotifyConnected = false,
  spotifyConfigured = false,
  player,
  activeTrackUri = null,
  onSelectTrack,
  previewPlayer,
  activePreviewEntryId = null,
  previewBusyEntryId = null,
  previewNotice = '',
  onSelectPreviewEntry,
  readOnly = false,
}: MixtapeSectionProps) {
  const [creatingPlaylist, setCreatingPlaylist] = useState(false);
  const [createdPlaylist, setCreatedPlaylist] = useState<CreateTeamPlaylistResponse | null>(null);
  const [playlistError, setPlaylistError] = useState<string>('');
  const [needsReconnect, setNeedsReconnect] = useState(false);

  const playableUris = useMemo(() => {
    const seen = new Set<string>();
    const uris: string[] = [];
    for (const entry of entries) {
      const uri = resolvedBySubId[entry.submission_id]?.track?.uri;
      if (uri && !seen.has(uri)) {
        seen.add(uri);
        uris.push(uri);
      }
    }
    return uris;
  }, [entries, resolvedBySubId]);

  const activeEntry = useMemo(() => {
    if (readOnly || !activeTrackUri) return null;
    for (const entry of entries) {
      const resolved = resolvedBySubId[entry.submission_id];
      if (resolved?.track?.uri === activeTrackUri) {
        return { entry, resolved };
      }
    }
    return null;
  }, [activeTrackUri, entries, readOnly, resolvedBySubId]);

  const activePreviewEntry = useMemo(() => {
    if (readOnly || spotifyConnected || !activePreviewEntryId) return null;
    const entry = entries.find((e) => e.submission_id === activePreviewEntryId);
    if (!entry) return null;
    return { entry, resolved: resolvedBySubId[entry.submission_id] };
  }, [activePreviewEntryId, entries, readOnly, resolvedBySubId, spotifyConnected]);

  const handleCreatePlaylist = async () => {
    if (readOnly || !quizId) return;
    setCreatingPlaylist(true);
    setPlaylistError('');
    setNeedsReconnect(false);
    try {
      // Pass already-resolved URIs once background resolution has finished so export is instant.
      const useResolvedUris = resolvingProgress === null && playableUris.length > 0;
      const result = await api.createTeamPlaylist(quizId, {
        name: `${quizTitle} — Office Mixtape 2026`,
        trackUris: useResolvedUris ? playableUris : undefined,
      });
      setCreatedPlaylist(result);
    } catch (err) {
      if (err instanceof HttpError) {
        setPlaylistError(err.message);
        setNeedsReconnect(err.needsReconnect || err.status === 403 || err.status === 401);
      } else {
        setPlaylistError(err instanceof Error ? err.message : 'Could not create playlist.');
      }
    } finally {
      setCreatingPlaylist(false);
    }
  };

  const activeCoverUrl = safeSpotifyImageUrl(activeEntry?.resolved.track?.album_image_url);
  const safePlaylistUrl = createdPlaylist?.external_url
    ? spotifyOpenLink({ uri: '', external_url: createdPlaylist.external_url })
    : null;

  return (
    <section className="space-y-6" aria-label="Office Mixtape 2026">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-bold uppercase tracking-widest text-[#1ED760]">
            Office Mixtape 2026
          </p>
          <h2 className="text-3xl font-extrabold sm:text-4xl">
            Everyone&apos;s #1 Song &amp; #1 Album on the Big Screen
          </h2>
        </div>

        {!readOnly && entries.length > 0 && (
          <div className="flex flex-wrap items-center gap-3">
            {spotifyConnected && player ? (
              <>
                {player.status === 'idle' && (
                  <button
                    type="button"
                    onClick={() => void player.activate()}
                    className="inline-flex items-center gap-2 rounded-xl border border-[#2A3137] bg-[#14171A] px-4 py-2.5 text-xs font-bold text-[#F5F7F5] hover:border-[#3D474F] hover:bg-[#1D2226]"
                  >
                    <Volume2 className="h-4 w-4 text-[#1ED760]" aria-hidden="true" />
                    Enable Big-Screen Audio
                  </button>
                )}
                {player.status === 'connecting' && (
                  <span className="inline-flex items-center gap-2 rounded-xl border border-[#2A3137] bg-[#14171A] px-3.5 py-2 text-xs font-semibold text-[#B3BDB8]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1ED760]" aria-hidden="true" />
                    Connecting Spotify Player…
                  </span>
                )}
                {player.status === 'ready' && (
                  <div className="inline-flex items-center gap-2.5 rounded-xl border border-[#1ED760]/35 bg-[#1ED760]/10 px-3.5 py-2 text-xs font-bold text-[#1ED760]">
                    <span className="h-2 w-2 rounded-full bg-[#1ED760]" aria-hidden="true" />
                    Web Player Ready
                    <label className="ml-1 inline-flex items-center gap-1.5 text-[#B3BDB8]">
                      <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={player.volume}
                        aria-label="Player volume"
                        onChange={(e) => void player.setVolume(Number(e.target.value))}
                        className="w-16 accent-[#1ED760]"
                      />
                    </label>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => void handleCreatePlaylist()}
                  disabled={creatingPlaylist}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#1ED760] px-4 py-2.5 text-xs font-bold text-[#071A0D] hover:bg-[#19C255] disabled:opacity-60"
                >
                  {creatingPlaylist ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      Creating Playlist…
                    </>
                  ) : (
                    <>
                      <ListMusic className="h-4 w-4" aria-hidden="true" />
                      Create Spotify Playlist
                    </>
                  )}
                </button>
              </>
            ) : (
              <>
                {previewPlayer && (
                  <div className="inline-flex items-center gap-2.5 rounded-xl border border-[#1ED760]/35 bg-[#1ED760]/10 px-3.5 py-2 text-xs font-bold text-[#1ED760]">
                    <span className="h-2 w-2 rounded-full bg-[#1ED760]" aria-hidden="true" />
                    30s Preview Audio
                    <label className="ml-1 inline-flex items-center gap-1.5 text-[#B3BDB8]">
                      <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={previewPlayer.volume}
                        aria-label="Preview audio volume"
                        onChange={(e) => previewPlayer.setVolume(Number(e.target.value))}
                        className="w-16 accent-[#1ED760]"
                      />
                    </label>
                  </div>
                )}
                {spotifyConfigured && (
                  <a
                    href="/api/auth/spotify/login"
                    className="inline-flex items-center gap-2 rounded-xl border border-[#1ED760]/40 bg-[#1ED760]/12 px-4 py-2.5 text-xs font-bold text-[#1ED760] hover:bg-[#1ED760]/20"
                  >
                    <Disc3 className="h-4 w-4" aria-hidden="true" />
                    Connect Spotify for Full Playback &amp; Playlist Export
                  </a>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Status banners: background resolution, player info, playlist result / reconnect */}
      {!readOnly && (
        <div className="space-y-3">
          {resolvingProgress && (
            <div className="inline-flex items-center gap-2 rounded-full border border-[#2A3137] bg-[#14171A] px-3.5 py-1.5 text-xs font-semibold text-[#B3BDB8]">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1ED760]" aria-hidden="true" />
              Fetching Spotify covers &amp; tracks ({resolvingProgress.done}/{resolvingProgress.total}
              )…
            </div>
          )}

          {rateLimited && (
            <div className="flex items-center gap-2 rounded-2xl border border-[#F5B82E]/35 bg-[#F5B82E]/10 px-4 py-3 text-xs text-[#F5B82E]">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Spotify temporarily rate-limited cover lookups — some cards show vinyl placeholders,
                and you can still open any song on Spotify.
              </span>
            </div>
          )}

          {player &&
            (player.status === 'non_premium' ||
              player.status === 'error' ||
              Boolean(player.playbackError)) &&
            (player.playbackError || player.statusMessage) && (
              <div className="flex items-center gap-2 rounded-2xl border border-[#F5B82E]/35 bg-[#F5B82E]/10 px-4 py-3 text-xs text-[#F5B82E]">
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{player.playbackError || player.statusMessage}</span>
              </div>
            )}

          {!spotifyConnected && (previewNotice || previewPlayer?.error) && (
            <div className="flex items-center gap-2 rounded-2xl border border-[#F5B82E]/35 bg-[#F5B82E]/10 px-4 py-3 text-xs text-[#F5B82E]">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{previewNotice || previewPlayer?.error}</span>
            </div>
          )}

          {activePreviewEntry && previewPlayer && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#1ED760]/40 bg-[#14171A] px-4 py-3">
              <div className="flex min-w-0 items-center gap-3">
                {safeSpotifyImageUrl(activePreviewEntry.resolved?.track?.album_image_url) ? (
                  <img
                    src={safeSpotifyImageUrl(activePreviewEntry.resolved?.track?.album_image_url) ?? ''}
                    alt=""
                    className="h-11 w-11 rounded-lg object-cover"
                  />
                ) : (
                  <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-[#0B0D0E] text-[#1ED760]">
                    <Disc3 className="h-6 w-6" aria-hidden="true" />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#1ED760]">
                    {previewPlayer.isPaused ? 'Paused' : '30s Preview'} ·{' '}
                    {activePreviewEntry.entry.nickname}&apos;s #1 Song
                  </div>
                  <div className="truncate text-sm font-bold text-[#F5F7F5]">
                    {activePreviewEntry.resolved?.track?.name ?? activePreviewEntry.entry.top_song}
                    {(activePreviewEntry.resolved?.track?.artist ||
                      activePreviewEntry.entry.top_artist) && (
                      <span className="font-normal text-[#B3BDB8]">
                        {' '}
                        —{' '}
                        {activePreviewEntry.resolved?.track?.artist ??
                          activePreviewEntry.entry.top_artist}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void previewPlayer.togglePlay()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1ED760] px-3.5 py-2 text-xs font-bold text-[#071A0D] hover:bg-[#19C255]"
              >
                {previewPlayer.isPaused ? (
                  <>
                    <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    Resume
                  </>
                ) : (
                  <>
                    <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    Pause
                  </>
                )}
              </button>
            </div>
          )}

          {activeEntry && player && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#1ED760]/40 bg-[#14171A] px-4 py-3">
              <div className="flex min-w-0 items-center gap-3">
                {activeCoverUrl ? (
                  <img
                    src={activeCoverUrl}
                    alt=""
                    className="h-11 w-11 rounded-lg object-cover"
                  />
                ) : (
                  <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-[#0B0D0E] text-[#1ED760]">
                    <Disc3 className="h-6 w-6" aria-hidden="true" />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#1ED760]">
                    {player.isPaused ? 'Paused' : 'Now Playing'} · {activeEntry.entry.nickname}&apos;s
                    #1 Song
                  </div>
                  <div className="truncate text-sm font-bold text-[#F5F7F5]">
                    {activeEntry.resolved.track?.name ?? activeEntry.entry.top_song}
                    {activeEntry.resolved.track?.artist && (
                      <span className="font-normal text-[#B3BDB8]">
                        {' '}
                        — {activeEntry.resolved.track.artist}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  const trackUri = activeEntry.resolved.track?.uri;
                  if (trackUri) {
                    void player.toggleOrPlayTrack(trackUri, 0);
                  } else {
                    void player.togglePlay();
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1ED760] px-3.5 py-2 text-xs font-bold text-[#071A0D] hover:bg-[#19C255]"
              >
                {player.isPaused ? (
                  <>
                    <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    Resume
                  </>
                ) : (
                  <>
                    <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    Pause
                  </>
                )}
              </button>
            </div>
          )}

          {createdPlaylist && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#1ED760]/40 bg-[#1ED760]/12 px-5 py-4">
              <div className="flex items-center gap-3">
                <CheckCircle2 className="h-5 w-5 shrink-0 text-[#1ED760]" aria-hidden="true" />
                <div>
                  <div className="text-sm font-bold text-[#F5F7F5]">
                    Created private playlist &ldquo;{createdPlaylist.name}&rdquo;
                  </div>
                  <div className="text-xs text-[#B3BDB8]">
                    {createdPlaylist.track_count}{' '}
                    {createdPlaylist.track_count === 1 ? 'track' : 'tracks'} added to your Spotify
                    account.
                  </div>
                </div>
              </div>
              {safePlaylistUrl && (
                <a
                  href={safePlaylistUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#1ED760] px-4 py-2 text-xs font-bold text-[#071A0D] hover:bg-[#19C255]"
                >
                  Open Playlist in Spotify
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              )}
            </div>
          )}

          {playlistError && (
            <div
              className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-5 py-4 ${
                needsReconnect
                  ? 'border-[#F5B82E]/40 bg-[#F5B82E]/10 text-[#F5B82E]'
                  : 'border-[#E84545]/40 bg-[#E84545]/10 text-[#E84545]'
              }`}
            >
              <div className="flex items-center gap-2.5 text-sm font-medium">
                <AlertCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span>{playlistError}</span>
              </div>
              {needsReconnect && (
                <a
                  href="/api/auth/spotify/login"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#F5B82E] px-4 py-2 text-xs font-bold text-[#071A0D] hover:opacity-90"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  Reconnect Spotify
                </a>
              )}
            </div>
          )}
        </div>
      )}

      {entries.length === 0 ? (
        <div className="rounded-3xl border border-[#2A3137] bg-[#14171A] p-8">
          <EmptyChartState
            title="No #1 Songs or #1 Albums yet"
            detail="Once teammates submit their Top Song or Top Album, the Office Mixtape wall will appear here."
          />
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {entries.map((entry) => {
            const resolved = resolvedBySubId[entry.submission_id];
            const track = resolved?.track ?? null;
            const coverUrl =
              safeSpotifyImageUrl(track?.album_image_url) ??
              safeSpotifyImageUrl(resolved?.album_image_url);
            const safeAlbumThumb = safeSpotifyImageUrl(resolved?.album_image_url);
            const albumThumbUrl = safeAlbumThumb && safeAlbumThumb !== coverUrl ? safeAlbumThumb : null;
            const isActiveTrack = Boolean(!readOnly && track?.uri && activeTrackUri === track.uri);
            const isPlayingSpotify = Boolean(isActiveTrack && player && !player.isPaused);
            const canPlaySpotify =
              !readOnly &&
              Boolean(onSelectTrack) &&
              Boolean(player) &&
              spotifyConnected &&
              Boolean(track?.uri) &&
              player?.status !== 'non_premium';
            const canPlayPreview =
              !readOnly &&
              !spotifyConnected &&
              Boolean(onSelectPreviewEntry) &&
              Boolean(previewPlayer) &&
              Boolean(track?.name || entry.top_song);
            const isPreviewActive = Boolean(
              canPlayPreview && activePreviewEntryId === entry.submission_id
            );
            const isPlayingPreview = Boolean(
              isPreviewActive && previewPlayer && !previewPlayer.isPaused
            );
            const isCardBusy = Boolean(
              canPlayPreview && previewBusyEntryId === entry.submission_id
            );
            const isCardActive = isActiveTrack || isPreviewActive;
            const isPlaying = isPlayingSpotify || isPlayingPreview;
            const canPlayInBrowser = canPlaySpotify || canPlayPreview;
            const handleCardPlay = () => {
              if (canPlaySpotify && track && onSelectTrack) {
                onSelectTrack(track.uri);
              } else if (canPlayPreview && onSelectPreviewEntry) {
                onSelectPreviewEntry(entry, track);
              }
            };
            const fallbackSearchQuery = [entry.top_song, entry.top_artist]
              .filter(Boolean)
              .join(' ');
            const externalUrl = track
              ? spotifyOpenLink(track)
              : fallbackSearchQuery
                ? `https://open.spotify.com/search/${encodeURIComponent(fallbackSearchQuery)}`
                : null;

            return (
              <article
                key={entry.submission_id}
                className={`group flex flex-col overflow-hidden rounded-2xl border bg-[#14171A] transition-colors ${
                  isCardActive
                    ? 'border-[#1ED760] shadow-[0_0_28px_rgba(30,215,96,0.18)]'
                    : 'border-[#2A3137] hover:border-[#3D474F]'
                }`}
              >
                {/* Vinyl sleeve visual */}
                <div className="relative aspect-square w-full overflow-hidden bg-[#0B0D0E]">
                  {coverUrl ? (
                    <img
                      src={coverUrl}
                      alt={`${entry.nickname}'s top track artwork`}
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                  ) : (
                    <div className="relative flex h-full w-full items-center justify-center bg-[#0B0D0E]">
                      {/* Stylized vinyl disc placeholder */}
                      <div
                        className={`relative flex h-40 w-40 items-center justify-center rounded-full border border-[#2A3137] bg-[radial-gradient(circle_at_center,#1ED760_0%,#1ED760_14%,#0B0D0E_15%,#14171A_35%,#0B0D0E_37%,#14171A_56%,#0B0D0E_58%,#1A2024_80%,#0B0D0E_100%)] shadow-inner ${
                          isPlaying ? 'animate-spin' : ''
                        }`}
                        style={isPlaying ? { animationDuration: '6s' } : undefined}
                      >
                        <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#1ED760] text-[#071A0D]">
                          <Disc3 className="h-5 w-5" aria-hidden="true" />
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Top badges */}
                  <div className="pointer-events-none absolute inset-x-3 top-3 flex items-center justify-between gap-2">
                    <span className="max-w-[70%] truncate rounded-full border border-[#2A3137]/80 bg-[#0B0D0E]/85 px-2.5 py-0.5 text-xs font-bold text-[#F5F7F5] backdrop-blur">
                      {entry.nickname}
                    </span>
                    {entry.top_song_play_count !== null && (
                      <span className="tabular-nums-mono rounded-full border border-[#1ED760]/40 bg-[#0B0D0E]/85 px-2 py-0.5 text-[11px] font-bold text-[#1ED760] backdrop-blur">
                        {entry.top_song_play_count.toLocaleString()}×
                      </span>
                    )}
                  </div>

                  {/* Click-to-play overlay button */}
                  {canPlayInBrowser && (
                    <button
                      type="button"
                      disabled={isCardBusy}
                      onClick={handleCardPlay}
                      aria-label={
                        isPlaying
                          ? `Pause ${track?.name ?? entry.top_song ?? 'song'} (${entry.nickname})`
                          : `Play ${track?.name ?? entry.top_song ?? 'song'} (${entry.nickname})`
                      }
                      className={`absolute bottom-3 right-3 flex h-12 w-12 items-center justify-center rounded-full bg-[#1ED760] text-[#071A0D] shadow-lg transition-transform hover:scale-105 disabled:opacity-60 ${
                        isCardActive
                          ? 'opacity-100'
                          : 'opacity-95 sm:opacity-90 sm:group-hover:opacity-100'
                      }`}
                    >
                      {isCardBusy ? (
                        <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                      ) : isPlaying ? (
                        <Pause className="h-5 w-5 fill-current" aria-hidden="true" />
                      ) : (
                        <Play className="ml-0.5 h-5 w-5 fill-current" aria-hidden="true" />
                      )}
                    </button>
                  )}
                </div>

                {/* Track & Album metadata */}
                <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                  <div className="space-y-1.5">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#1ED760]">
                      #1 Song
                    </div>
                    <div className="line-clamp-2 text-sm font-bold text-[#F5F7F5]">
                      {track?.name ?? entry.top_song ?? 'No #1 song listed'}
                    </div>
                    {(track?.artist || entry.top_artist) && (
                      <div className="truncate text-xs text-[#B3BDB8]">
                        {track?.artist ?? entry.top_artist}
                      </div>
                    )}
                  </div>

                  {entry.top_album && (
                    <div className="flex items-center gap-2 rounded-xl border border-[#2A3137] bg-[#0B0D0E]/75 px-2.5 py-2">
                      {albumThumbUrl ? (
                        <img
                          src={albumThumbUrl}
                          alt=""
                          className="h-7 w-7 shrink-0 rounded object-cover"
                        />
                      ) : (
                        <Disc3 className="h-4 w-4 shrink-0 text-[#F5B82E]" aria-hidden="true" />
                      )}
                      <div className="min-w-0">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-[#8B9690]">
                          #1 Album
                        </div>
                        <div className="truncate text-xs font-semibold text-[#F5F7F5]">
                          {entry.top_album}
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 pt-1">
                    {canPlayInBrowser ? (
                      <button
                        type="button"
                        disabled={isCardBusy}
                        onClick={handleCardPlay}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold disabled:opacity-60 ${
                          isPlaying
                            ? 'bg-[#1ED760]/15 text-[#1ED760]'
                            : 'bg-[#1D2226] text-[#F5F7F5] hover:bg-[#2A3137]'
                        }`}
                      >
                        {isCardBusy ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            Loading…
                          </>
                        ) : isPlaying ? (
                          <>
                            <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                            Playing
                          </>
                        ) : (
                          <>
                            <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                            {canPlayPreview ? 'Preview' : 'Play'}
                          </>
                        )}
                      </button>
                    ) : (
                      <span className="text-[11px] text-[#8B9690]">
                        {readOnly
                          ? externalUrl
                            ? 'Listen on Spotify'
                            : 'Vinyl preview'
                          : spotifyConnected
                            ? resolvingProgress
                              ? 'Resolving…'
                              : track
                                ? 'Open in Spotify'
                                : 'Track unverified'
                            : 'Vinyl preview'}
                      </span>
                    )}

                    {externalUrl && (
                      <a
                        href={externalUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#B3BDB8] hover:text-[#1ED760]"
                        aria-label={`Open ${entry.nickname}'s top song in Spotify`}
                      >
                        Spotify
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

interface ShareTeamWrappedDialogProps {
  open: boolean;
  quizTitle: string;
  shareToken: string | null;
  busy: boolean;
  error: string;
  onClose: () => void;
  onEnable: () => void;
  onDisable: () => void;
}

function ShareTeamWrappedDialog({
  open,
  quizTitle,
  shareToken,
  busy,
  error,
  onClose,
  onEnable,
  onDisable,
}: ShareTeamWrappedDialogProps) {
  const [copied, setCopied] = useState(false);
  const [showQr, setShowQr] = useState(false);

  const shareUrl = shareToken ? `${window.location.origin}/wrapped/${shareToken}` : '';

  useEffect(() => {
    if (!open) {
      setCopied(false);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!shareToken) {
      setCopied(false);
      setShowQr(false);
    }
  }, [shareToken]);

  if (!open) return null;

  const copyShareUrl = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback: let the user copy from the read-only input manually
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-wrapped-dialog-title"
        aria-describedby="share-wrapped-dialog-desc"
        className="w-full max-w-lg rounded-2xl border border-[#2A3137] bg-[#14171A] p-6 shadow-2xl space-y-5"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#1ED760]">
              <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
              Share Team Wrapped
            </div>
            <h2 id="share-wrapped-dialog-title" className="text-xl font-extrabold text-[#F5F7F5]">
              {quizTitle}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="rounded-lg p-1.5 text-[#8B9690] hover:bg-[#1D2226] hover:text-[#F5F7F5]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <p id="share-wrapped-dialog-desc" className="text-sm leading-relaxed text-[#B3BDB8]">
          Anyone with this link can view and scroll through the read-only Team Wrapped page. Your
          Quiz Studio, submissions form, and Spotify controls stay private.
        </p>

        {error && (
          <div className="flex items-center gap-2 rounded-xl border border-[#E84545]/40 bg-[#E84545]/10 px-3.5 py-2.5 text-xs font-medium text-[#E84545]">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {shareToken ? (
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={shareUrl}
                aria-label="Shareable Team Wrapped link"
                onFocus={(e) => e.currentTarget.select()}
                className="min-w-0 flex-1 rounded-xl border border-[#2A3137] bg-[#0B0D0E] px-3.5 py-2.5 text-xs font-mono text-[#F5F7F5] focus:border-[#1ED760] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void copyShareUrl()}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#1ED760] px-4 py-2.5 text-xs font-bold text-[#071A0D] hover:bg-[#19C255]"
              >
                {copied ? (
                  <>
                    <Check className="h-4 w-4" aria-hidden="true" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" aria-hidden="true" />
                    Copy link
                  </>
                )}
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={`/wrapped/${shareToken}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#2A3137] bg-[#0B0D0E] px-3 py-1.5 text-xs font-semibold text-[#F5F7F5] hover:bg-[#1D2226]"
                >
                  Open shared view
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
                <button
                  type="button"
                  onClick={() => setShowQr((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#2A3137] bg-[#0B0D0E] px-3 py-1.5 text-xs font-semibold text-[#B3BDB8] hover:bg-[#1D2226] hover:text-[#F5F7F5]"
                >
                  {showQr ? 'Hide QR code' : 'Show QR code'}
                </button>
              </div>

              <button
                type="button"
                onClick={onDisable}
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E84545]/40 bg-[#E84545]/10 px-3 py-1.5 text-xs font-bold text-[#E84545] hover:bg-[#E84545]/20 disabled:opacity-60"
              >
                {busy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Link2Off className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                Disable link
              </button>
            </div>

            {showQr && (
              <div className="flex flex-col items-center gap-2 rounded-2xl border border-[#2A3137] bg-[#0B0D0E]/80 py-5">
                <QrCodeBox url={shareUrl} size={168} label="Team Wrapped share QR code" />
                <span className="text-xs text-[#8B9690]">Scan to open Team Wrapped on mobile</span>
              </div>
            )}

            <p className="text-xs text-[#8B9690]">
              Disabling revokes this link immediately. Enabling again creates a brand-new link.
            </p>
          </div>
        ) : (
          <div className="flex flex-col items-start gap-4 rounded-2xl border border-[#2A3137] bg-[#0B0D0E]/70 p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#B3BDB8]">
              <span className="h-2 w-2 rounded-full bg-[#8B9690]" aria-hidden="true" />
              Currently private — only you can view this page.
            </div>
            <button
              type="button"
              onClick={onEnable}
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-xl bg-[#1ED760] px-4 py-2.5 text-xs font-bold text-[#071A0D] hover:bg-[#19C255] disabled:opacity-60"
            >
              {busy ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Creating link…
                </>
              ) : (
                <>
                  <Link2 className="h-4 w-4" aria-hidden="true" />
                  Enable share link
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

interface TeamWrappedShellProps {
  data: TeamWrappedBody;
  defaultMode: ViewMode;
  mixtapeProps: MixtapeSectionProps;
  headerLeft?: ReactNode;
  headerRight?: ReactNode;
  emptyDescription: string;
  emptyAction?: ReactNode;
}

function TeamWrappedShell({
  data,
  defaultMode,
  mixtapeProps,
  headerLeft,
  headerRight,
  emptyDescription,
  emptyAction,
}: TeamWrappedShellProps) {
  const [mode, setMode] = useState<ViewMode>(defaultMode);
  const [slideIndex, setSlideIndex] = useState(0);

  const goPrev = useCallback(() => {
    setSlideIndex((idx) => Math.max(0, idx - 1));
  }, []);

  const goNext = useCallback(() => {
    setSlideIndex((idx) => Math.min(SLIDES.length - 1, idx + 1));
  }, []);

  useEffect(() => {
    if (mode !== 'deck' || data.totals.member_count === 0) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"]')) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        goNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrev();
      } else if (e.key === ' ' && tag !== 'BUTTON' && tag !== 'A') {
        e.preventDefault();
        goNext();
      } else if (e.key >= '1' && e.key <= String(SLIDES.length)) {
        const next = Number(e.key) - 1;
        if (next >= 0 && next < SLIDES.length) {
          setSlideIndex(next);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode, data.totals.member_count, goNext, goPrev]);

  const hasSubmissions = data.totals.member_count > 0;

  return (
    <div className="flex min-h-screen flex-col bg-[#0B0D0E] text-[#F5F7F5]">
      <header className="sticky top-0 z-20 border-b border-[#2A3137] bg-[#14171A]/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-3.5">
          <div className="flex flex-wrap items-center gap-3">
            {headerLeft}
            <div className="flex items-center gap-2">
              <Disc3 className="h-5 w-5 text-[#1ED760]" aria-hidden="true" />
              <h1 className="text-lg font-bold sm:text-xl">{data.quiz_title}</h1>
            </div>
            <span className="rounded-full border border-[#1ED760]/35 bg-[#1ED760]/12 px-2.5 py-0.5 text-xs font-bold text-[#1ED760]">
              Team Wrapped 2026
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {hasSubmissions && (
              <div
                className="inline-flex rounded-xl border border-[#2A3137] bg-[#0B0D0E] p-1"
                role="group"
                aria-label="Display mode"
              >
                <button
                  type="button"
                  aria-pressed={mode === 'deck'}
                  onClick={() => setMode('deck')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold ${
                    mode === 'deck'
                      ? 'bg-[#1ED760] text-[#071A0D]'
                      : 'text-[#B3BDB8] hover:text-[#F5F7F5]'
                  }`}
                >
                  <Presentation className="h-3.5 w-3.5" aria-hidden="true" />
                  Slide Deck
                </button>
                <button
                  type="button"
                  aria-pressed={mode === 'overview'}
                  onClick={() => setMode('overview')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold ${
                    mode === 'overview'
                      ? 'bg-[#1ED760] text-[#071A0D]'
                      : 'text-[#B3BDB8] hover:text-[#F5F7F5]'
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                  Full Overview
                </button>
              </div>
            )}
            {headerRight}
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-6 py-8">
        {!hasSubmissions ? (
          <div className="my-auto mx-auto max-w-lg rounded-3xl border border-[#2A3137] bg-[#14171A] p-10 text-center space-y-4">
            <Users className="mx-auto h-12 w-12 text-[#8B9690]" aria-hidden="true" />
            <h2 className="text-2xl font-extrabold">No submissions yet</h2>
            <p className="text-sm text-[#B3BDB8]">{emptyDescription}</p>
            {emptyAction}
          </div>
        ) : mode === 'deck' ? (
          <div className="flex flex-1 flex-col justify-between gap-8">
            <div className="my-auto">
              {slideIndex === 0 && <SlideTotals data={data} />}
              {slideIndex === 1 && <SlideMinutesAndAge data={data} />}
              {slideIndex === 2 && <SlideExplorerAndStatus data={data} />}
              {slideIndex === 3 && <SlideAwards data={data} />}
              {slideIndex === 4 && <SlideWorldTour data={data} />}
              {slideIndex === 5 && <SlideOfficeMixtape {...mixtapeProps} />}
            </div>

            <footer className="sticky bottom-4 z-10 mx-auto flex w-full max-w-4xl flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#2A3137] bg-[#14171A]/95 px-4 py-3 backdrop-blur">
              <button
                type="button"
                onClick={goPrev}
                disabled={slideIndex === 0}
                className="inline-flex items-center gap-1 rounded-lg border border-[#2A3137] bg-[#0B0D0E] px-3.5 py-2 text-xs font-bold text-[#F5F7F5] hover:bg-[#1D2226] disabled:opacity-35"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                Prev
              </button>

              <div className="flex flex-wrap items-center gap-2">
                {SLIDES.map((slide, idx) => {
                  const active = idx === slideIndex;
                  return (
                    <button
                      key={slide.id}
                      type="button"
                      onClick={() => setSlideIndex(idx)}
                      aria-label={`Slide ${idx + 1}: ${slide.label}`}
                      aria-current={active ? 'step' : undefined}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold ${
                        active
                          ? 'bg-[#1ED760] text-[#071A0D]'
                          : 'bg-[#1D2226] text-[#B3BDB8] hover:text-[#F5F7F5]'
                      }`}
                    >
                      <span className="tabular-nums-mono">{idx + 1}</span>
                      <span className="hidden sm:inline">{slide.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2.5">
                <span className="hidden text-[11px] text-[#8B9690] md:inline">
                  Space / ← →
                </span>
                {slideIndex < SLIDES.length - 1 ? (
                  <button
                    type="button"
                    onClick={goNext}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#1ED760] px-3.5 py-2 text-xs font-bold text-[#071A0D] hover:bg-[#19C255]"
                  >
                    Next
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setMode('overview')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#F5B82E] px-3.5 py-2 text-xs font-bold text-[#071A0D] hover:opacity-90"
                  >
                    <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
                    All Cards
                  </button>
                )}
              </div>
            </footer>
          </div>
        ) : (
          <div className="space-y-14 pb-12">
            <SlideTotals data={data} />
            <SlideMinutesAndAge data={data} />
            <SlideExplorerAndStatus data={data} />
            <SlideAwards data={data} />
            <SlideWorldTour data={data} />
            <SlideOfficeMixtape {...mixtapeProps} />
          </div>
        )}
        <div className="mt-8 border-t border-[#2A3137] pt-5 text-center text-xs text-[#8B9690]">
          <Link to="/privacy" className="underline underline-offset-4 hover:text-[#F5F7F5]">
            Privacy Notice
          </Link>
        </div>
      </main>
    </div>
  );
}

export function TeamWrappedPage() {
  const { quizId = '' } = useParams();
  const [data, setData] = useState<TeamWrappedData | null>(null);
  const [error, setError] = useState('');

  // Host Share modal state
  const [shareToken, setShareToken] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareBusy, setShareBusy] = useState(false);
  const [shareError, setShareError] = useState('');

  // Spotify connection & Office Mixtape background resolution state
  const [spotifyConnected, setSpotifyConnected] = useState(false);
  const [spotifyCatalogAvailable, setSpotifyCatalogAvailable] = useState(false);
  const [spotifyConfigured, setSpotifyConfigured] = useState(false);
  const [resolvedMixtape, setResolvedMixtape] = useState<Record<string, ResolvedMixtapeItem>>({});
  const [resolvingProgress, setResolvingProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [mixtapeRateLimited, setMixtapeRateLimited] = useState(false);

  const player = useSpotifyPlayer();
  const [activeTrackUri, setActiveTrackUri] = useState<string | null>(null);
  const pendingPlayUriRef = useRef<string | null>(null);

  const previewPlayer = usePreviewAudioPlayer();
  const [activePreviewEntryId, setActivePreviewEntryId] = useState<string | null>(null);
  const [previewBusyEntryId, setPreviewBusyEntryId] = useState<string | null>(null);
  const [previewNotice, setPreviewNotice] = useState('');
  const previewUrlCacheRef = useRef<Map<string, string | null>>(new Map());
  const previewReqSeqRef = useRef(0);

  useEffect(() => {
    let active = true;
    api
      .getTeamWrapped(quizId)
      .then((res) => {
        if (active) {
          setData(res);
          setShareToken(res.share_token ?? null);
        }
      })
      .catch((err: Error) => {
        if (active) setError(err.message);
      });

    api
      .getAuthMe()
      .then((auth) => {
        if (active) {
          const connected = Boolean(auth.host?.spotify_connected);
          setSpotifyConnected(connected);
          setSpotifyCatalogAvailable(
            Boolean(
              auth.host?.spotify_catalog_available ?? auth.spotify_catalog_available ?? connected
            )
          );
          setSpotifyConfigured(auth.spotify_configured);
        }
      })
      .catch(() => {
        // Non-blocking: Team Wrapped still works offline/without Spotify auth metadata
      });

    return () => {
      active = false;
    };
  }, [quizId]);

  // Resolve mixtape tracks & album covers in small batches of 5 so Render Free never times out
  useEffect(() => {
    if (!data || !spotifyCatalogAvailable || data.mixtape_entries.length === 0) return;

    const targetIds = data.mixtape_entries
      .filter((e) => Boolean(e.top_song || e.top_album))
      .map((e) => e.submission_id);
    if (targetIds.length === 0) return;

    let active = true;
    setMixtapeRateLimited(false);
    setResolvingProgress({ done: 0, total: targetIds.length });

    (async () => {
      let done = 0;
      for (let i = 0; i < targetIds.length; i += MIXTAPE_RESOLVE_BATCH_SIZE) {
        if (!active) return;
        const batch = targetIds.slice(i, i + MIXTAPE_RESOLVE_BATCH_SIZE);
        try {
          const res = await api.resolveTeamMixtape(quizId, batch);
          if (!active) return;
          setResolvedMixtape((prev) => {
            const next = { ...prev };
            for (const item of res.items) {
              next[item.submission_id] = item;
            }
            return next;
          });
          done = Math.min(targetIds.length, done + batch.length);
          setResolvingProgress({ done, total: targetIds.length });
          if (res.rate_limited) {
            setMixtapeRateLimited(true);
            break;
          }
          if (!res.spotify_connected) {
            setSpotifyCatalogAvailable(false);
            break;
          }
        } catch {
          // Stop batching on network/server failure; already-resolved cards stay usable
          break;
        }
      }
      if (active) {
        setResolvingProgress(null);
      }
    })();

    return () => {
      active = false;
    };
  }, [data, quizId, spotifyCatalogAvailable]);

  // Auto-start queued track as soon as Web Playback SDK finishes connecting after a click
  useEffect(() => {
    if (player.status === 'ready' && player.deviceId && pendingPlayUriRef.current) {
      const uri = pendingPlayUriRef.current;
      pendingPlayUriRef.current = null;
      setActiveTrackUri(uri);
      void player.playTrack(uri, 0);
    }
  }, [player.status, player.deviceId, player.playTrack]);

  const handleSelectMixtapeTrack = useCallback(
    (uri: string) => {
      player.unlockAudio();
      if (player.status === 'ready') {
        if (activeTrackUri === uri && !player.isPaused) {
          void player.pause();
        } else {
          setActiveTrackUri(uri);
          void player.playTrack(uri, 0);
        }
        return;
      }

      if (player.status === 'idle' || player.status === 'error') {
        pendingPlayUriRef.current = uri;
        void player.activate();
      } else if (player.status === 'connecting') {
        pendingPlayUriRef.current = uri;
      }
    },
    [activeTrackUri, player]
  );

  const handleSelectPreviewEntry = useCallback(
    async (entry: MixtapeEntry, track: TrackRef | null) => {
      previewPlayer.unlockAudio();
      setPreviewNotice('');

      if (activePreviewEntryId === entry.submission_id && previewPlayer.currentUrl) {
        await previewPlayer.togglePlay(previewPlayer.currentUrl);
        return;
      }

      let title = track?.name?.trim() ?? '';
      let artist = track?.artist?.trim() ?? '';
      if (!title && entry.top_song) {
        const parts = entry.top_song.split(/\s+[-–—]\s+/);
        if (parts.length >= 2) {
          title = parts[0].trim();
          artist = parts.slice(1).join(' - ').trim();
        } else {
          title = entry.top_song.trim();
          artist = entry.top_artist?.trim() ?? '';
        }
      }
      if (!title) return;

      const cacheKey = `${title.toLowerCase()}::${artist.toLowerCase()}`;
      const seq = ++previewReqSeqRef.current;
      setPreviewBusyEntryId(entry.submission_id);

      try {
        let safeUrl: string | null;
        if (previewUrlCacheRef.current.has(cacheKey)) {
          safeUrl = previewUrlCacheRef.current.get(cacheKey) ?? null;
        } else {
          const res = await api.getAudioPreview(title, artist);
          safeUrl = safePreviewAudioUrl(res.preview_url);
          previewUrlCacheRef.current.set(cacheKey, safeUrl);
        }
        if (previewReqSeqRef.current !== seq) return;
        if (!safeUrl) {
          setPreviewNotice(
            `No 30s preview clip found for "${title}" — click Spotify on the card to open it.`
          );
          return;
        }
        setActivePreviewEntryId(entry.submission_id);
        await previewPlayer.playUrl(safeUrl);
      } catch {
        if (previewReqSeqRef.current === seq) {
          setPreviewNotice(`Could not load 30s preview for "${title}" — open it in Spotify instead.`);
        }
      } finally {
        if (previewReqSeqRef.current === seq) {
          setPreviewBusyEntryId(null);
        }
      }
    },
    [activePreviewEntryId, previewPlayer]
  );

  const handleEnableShare = useCallback(async () => {
    setShareBusy(true);
    setShareError('');
    try {
      const res = await api.enableTeamWrappedShare(quizId);
      setShareToken(res.share_token);
    } catch (err) {
      setShareError(err instanceof Error ? err.message : 'Could not enable sharing.');
    } finally {
      setShareBusy(false);
    }
  }, [quizId]);

  const handleDisableShare = useCallback(async () => {
    setShareBusy(true);
    setShareError('');
    try {
      await api.disableTeamWrappedShare(quizId);
      setShareToken(null);
    } catch (err) {
      setShareError(err instanceof Error ? err.message : 'Could not disable sharing.');
    } finally {
      setShareBusy(false);
    }
  }, [quizId]);

  if (error) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#0B0D0E] px-6 text-center text-[#F5F7F5]">
        <p className="text-lg font-semibold text-[#E84545]">{error}</p>
        <Link
          to={`/host/quizzes/${quizId}`}
          className="inline-flex items-center gap-2 rounded-lg border border-[#2A3137] bg-[#14171A] px-4 py-2 text-sm font-semibold hover:bg-[#1D2226]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to Quiz Studio
        </Link>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0B0D0E] text-[#B3BDB8]">
        Loading Team Wrapped 2026...
      </div>
    );
  }

  return (
    <>
      <TeamWrappedShell
        data={data}
        defaultMode="deck"
        mixtapeProps={{
          quizId,
          quizTitle: data.quiz_title,
          entries: data.mixtape_entries,
          resolvedBySubId: resolvedMixtape,
          resolvingProgress,
          rateLimited: mixtapeRateLimited,
          spotifyConnected,
          spotifyConfigured,
          player,
          activeTrackUri,
          onSelectTrack: handleSelectMixtapeTrack,
          previewPlayer,
          activePreviewEntryId,
          previewBusyEntryId,
          previewNotice,
          onSelectPreviewEntry: (entry, track) => {
            void handleSelectPreviewEntry(entry, track);
          },
        }}
        headerLeft={
          <Link
            to={`/host/quizzes/${quizId}`}
            className="inline-flex items-center gap-1.5 text-sm text-[#B3BDB8] hover:text-[#F5F7F5]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Studio
          </Link>
        }
        headerRight={
          <button
            type="button"
            onClick={() => {
              setShareError('');
              setShareOpen(true);
            }}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors ${
              shareToken
                ? 'border-[#1ED760]/45 bg-[#1ED760]/12 text-[#1ED760] hover:bg-[#1ED760]/20'
                : 'border-[#2A3137] bg-[#0B0D0E] text-[#F5F7F5] hover:border-[#3D474F] hover:bg-[#1D2226]'
            }`}
          >
            <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
            {shareToken ? 'Shared' : 'Share'}
          </button>
        }
        emptyDescription="Share your quiz intake link or import a CSV/XLSX in Quiz Studio to unlock your Team Wrapped 2026 showcase."
        emptyAction={
          <Link
            to={`/host/quizzes/${quizId}`}
            className="inline-flex items-center gap-2 rounded-lg bg-[#1ED760] px-5 py-2.5 text-sm font-bold text-[#071A0D] hover:bg-[#19C255]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Go to Quiz Studio
          </Link>
        }
      />

      <ShareTeamWrappedDialog
        open={shareOpen}
        quizTitle={data.quiz_title}
        shareToken={shareToken}
        busy={shareBusy}
        error={shareError}
        onClose={() => setShareOpen(false)}
        onEnable={() => void handleEnableShare()}
        onDisable={() => void handleDisableShare()}
      />
    </>
  );
}

export function SharedTeamWrappedPage() {
  const { token = '' } = useParams();
  const [data, setData] = useState<SharedTeamWrappedData | null>(null);
  const [error, setError] = useState('');
  const [wakingUp, setWakingUp] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    setError('');
    setWakingUp(false);

    api
      .getSharedTeamWrapped(token, {
        signal: controller.signal,
        onWakeupRetry: () => setWakingUp(true),
      })
      .then((res) => {
        if (!controller.signal.aborted) {
          setData(res);
          setWakingUp(false);
        }
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setWakingUp(false);
        if (err instanceof HttpError && err.status === 404) {
          setError('This Team Wrapped share link is unavailable or has been disabled.');
        } else {
          setError(err instanceof Error ? err.message : 'Could not load Team Wrapped.');
        }
      });

    return () => {
      controller.abort();
    };
  }, [token]);

  const resolvedBySubId = useMemo(() => {
    const map: Record<string, ResolvedMixtapeItem> = {};
    for (const item of data?.resolved_mixtape ?? []) {
      map[item.submission_id] = item;
    }
    return map;
  }, [data]);

  if (error) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#0B0D0E] px-6 text-center text-[#F5F7F5]">
        <Disc3 className="h-10 w-10 text-[#8B9690]" aria-hidden="true" />
        <h1 className="text-xl font-extrabold">Team Wrapped unavailable</h1>
        <p className="max-w-md text-sm text-[#B3BDB8]">{error}</p>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-2 bg-[#0B0D0E] px-6 text-center text-[#B3BDB8]">
        <Loader2 className="h-6 w-6 animate-spin text-[#1ED760]" aria-hidden="true" />
        <p className="text-sm font-semibold">
          {wakingUp ? 'Waking up the server…' : 'Loading Team Wrapped 2026…'}
        </p>
      </div>
    );
  }

  return (
    <TeamWrappedShell
      data={data}
      defaultMode="overview"
      mixtapeProps={{
        quizTitle: data.quiz_title,
        entries: data.mixtape_entries,
        resolvedBySubId,
        readOnly: true,
      }}
      emptyDescription="No Wrapped stats have been submitted for this team yet."
    />
  );
}
