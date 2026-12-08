import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Compass,
  Crown,
  Disc3,
  Flame,
  Globe2,
  HeartHandshake,
  LayoutGrid,
  MapPin,
  Music2,
  Presentation,
  Repeat2,
  Sparkles,
  Trophy,
  Users,
} from 'lucide-react';
import { api } from '../api/client';
import type {
  ExplorerArchetype,
  ExplorerPoint,
  ListeningAgeEntry,
  MinutesRankingEntry,
  SharedItem,
  SoundStatusSlice,
  TeamWrappedData,
} from '../types/models';
import {
  formatCompactNumber,
  layoutDonutSegments,
  layoutExplorerScatter,
  layoutListeningAgePoints,
  scaleLinear,
} from '../utils/teamWrappedCharts';

type ViewMode = 'deck' | 'overview';

const SLIDES = [
  { id: 'totals', label: 'Team Totals' },
  { id: 'minutes-age', label: 'Minutes & Age' },
  { id: 'explorer-status', label: 'Explorer & Status' },
  { id: 'awards', label: 'Team Awards' },
  { id: 'world-tour', label: 'World Tour' },
] as const;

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

function SlideTotals({ data }: { data: TeamWrappedData }) {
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

function SlideMinutesAndAge({ data }: { data: TeamWrappedData }) {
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
  data: TeamWrappedData['explorer_vs_repeater'];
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

function SlideExplorerAndStatus({ data }: { data: TeamWrappedData }) {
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

function SlideAwards({ data }: { data: TeamWrappedData }) {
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

function SlideWorldTour({ data }: { data: TeamWrappedData }) {
  const { listening_places, audio_twins } = data.locations;
  const hasAny = listening_places.length > 0 || audio_twins.length > 0;

  return (
    <section className="space-y-6" aria-label="Team World Tour">
      <div className="space-y-1">
        <p className="text-xs font-bold uppercase tracking-widest text-[#FF6B2B]">
          Team World Tour
        </p>
        <h2 className="text-3xl font-extrabold sm:text-4xl">
          Listening Places &amp; Audio Twins around the map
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
        <div className="grid gap-6 lg:grid-cols-2">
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
              <div className="grid gap-3 sm:grid-cols-2">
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

          <div className="rounded-3xl border border-[#2A3137] bg-[#14171A] p-6 sm:p-8 space-y-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Globe2 className="h-5 w-5 text-[#38BDF8]" aria-hidden="true" />
                <h3 className="text-xl font-bold">Audio Twin Destinations</h3>
              </div>
              <span className="tabular-nums-mono text-xs font-bold text-[#8B9690]">
                {audio_twins.length} {audio_twins.length === 1 ? 'twin' : 'twins'}
              </span>
            </div>

            {audio_twins.length === 0 ? (
              <EmptyChartState
                title="No Audio Twins logged"
                detail="Teammates' Audio Twin cities and gift songs appear here."
              />
            ) : (
              <div className="space-y-3">
                {audio_twins.map((twin, idx) => (
                  <div
                    key={`${twin.nickname}-${twin.location}-${idx}`}
                    className="rounded-2xl border border-[#2A3137] bg-[#0B0D0E]/75 p-4 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-[#38BDF8]">{twin.location}</span>
                      <span className="rounded-md bg-[#1D2226] px-2.5 py-0.5 text-xs font-semibold text-[#F5F7F5]">
                        {twin.nickname}&apos;s twin
                      </span>
                    </div>
                    {twin.gift_song && (
                      <div className="flex items-center gap-2 text-xs text-[#B3BDB8]">
                        <Music2 className="h-3.5 w-3.5 shrink-0 text-[#F5B82E]" aria-hidden="true" />
                        <span>Gift song: {twin.gift_song}</span>
                      </div>
                    )}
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

export function TeamWrappedPage() {
  const { quizId = '' } = useParams();
  const [data, setData] = useState<TeamWrappedData | null>(null);
  const [error, setError] = useState('');
  const [mode, setMode] = useState<ViewMode>('deck');
  const [slideIndex, setSlideIndex] = useState(0);

  useEffect(() => {
    let active = true;
    api
      .getTeamWrapped(quizId)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err: Error) => {
        if (active) setError(err.message);
      });
    return () => {
      active = false;
    };
  }, [quizId]);

  const goPrev = useCallback(() => {
    setSlideIndex((idx) => Math.max(0, idx - 1));
  }, []);

  const goNext = useCallback(() => {
    setSlideIndex((idx) => Math.min(SLIDES.length - 1, idx + 1));
  }, []);

  useEffect(() => {
    if (mode !== 'deck' || !data || data.totals.member_count === 0) return;

    const onKeyDown = (e: KeyboardEvent) => {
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
  }, [mode, data, goNext, goPrev]);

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

  const hasSubmissions = data.totals.member_count > 0;

  return (
    <div className="flex min-h-screen flex-col bg-[#0B0D0E] text-[#F5F7F5]">
      <header className="sticky top-0 z-20 border-b border-[#2A3137] bg-[#14171A]/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-3.5">
          <div className="flex flex-wrap items-center gap-3">
            <Link
              to={`/host/quizzes/${quizId}`}
              className="inline-flex items-center gap-1.5 text-sm text-[#B3BDB8] hover:text-[#F5F7F5]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Studio
            </Link>
            <div className="flex items-center gap-2">
              <Disc3 className="h-5 w-5 text-[#1ED760]" aria-hidden="true" />
              <h1 className="text-lg font-bold sm:text-xl">{data.quiz_title}</h1>
            </div>
            <span className="rounded-full border border-[#1ED760]/35 bg-[#1ED760]/12 px-2.5 py-0.5 text-xs font-bold text-[#1ED760]">
              Team Wrapped 2026
            </span>
          </div>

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
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-6 py-8">
        {!hasSubmissions ? (
          <div className="my-auto mx-auto max-w-lg rounded-3xl border border-[#2A3137] bg-[#14171A] p-10 text-center space-y-4">
            <Users className="mx-auto h-12 w-12 text-[#8B9690]" aria-hidden="true" />
            <h2 className="text-2xl font-extrabold">No submissions yet</h2>
            <p className="text-sm text-[#B3BDB8]">
              Share your quiz intake link or import a CSV/XLSX in Quiz Studio to unlock your Team
              Wrapped 2026 showcase.
            </p>
            <Link
              to={`/host/quizzes/${quizId}`}
              className="inline-flex items-center gap-2 rounded-lg bg-[#1ED760] px-5 py-2.5 text-sm font-bold text-[#071A0D] hover:bg-[#19C255]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Go to Quiz Studio
            </Link>
          </div>
        ) : mode === 'deck' ? (
          <div className="flex flex-1 flex-col justify-between gap-8">
            <div className="my-auto">
              {slideIndex === 0 && <SlideTotals data={data} />}
              {slideIndex === 1 && <SlideMinutesAndAge data={data} />}
              {slideIndex === 2 && <SlideExplorerAndStatus data={data} />}
              {slideIndex === 3 && <SlideAwards data={data} />}
              {slideIndex === 4 && <SlideWorldTour data={data} />}
            </div>

            <footer className="sticky bottom-4 z-10 mx-auto flex w-full max-w-3xl flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#2A3137] bg-[#14171A]/95 px-4 py-3 backdrop-blur">
              <button
                type="button"
                onClick={goPrev}
                disabled={slideIndex === 0}
                className="inline-flex items-center gap-1 rounded-lg border border-[#2A3137] bg-[#0B0D0E] px-3.5 py-2 text-xs font-bold text-[#F5F7F5] hover:bg-[#1D2226] disabled:opacity-35"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                Prev
              </button>

              <div className="flex items-center gap-2">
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
          </div>
        )}
      </main>
    </div>
  );
}
