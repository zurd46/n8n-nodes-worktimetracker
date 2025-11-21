import {
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	IDataObject,
} from 'n8n-workflow';
import { DateTime } from 'luxon';

interface IWorkTimeEntry extends IDataObject {
	start: string;
	stop: string;
	duration_seconds: number;
	duration_human: string;
	timezone: string;
	session_date?: string;
	timestamp: number;
}

interface IWorkTimeStorage {
	sessions?: IWorkTimeEntry[];
}

interface IWorkTimeSummaryResult extends IDataObject {
	total_sessions: number;
	total_duration_seconds: number;
	total_duration_human: string;
	average_duration_seconds: number;
	average_duration_human: string;
	earliest_start: string;
	latest_stop: string;
	sessions: IWorkTimeEntry[];
	summary_generated_at: string;
	timezone: string;
	date_range?: string;
}

export class WorkTimeSummary implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'WorkTimeSummary',
		name: 'workTimeSummary',
		icon: 'file:workTimeSummary.svg',
		group: ['transform'],
		version: 1,
		description: 'Aggregate and summarize all work time tracking sessions from WorkTimeTracker',
		defaults: {
			name: 'WorkTimeSummary',
		},
		inputs: [],
		outputs: ['main'],
		properties: [
			{
				displayName: 'Timezone',
				name: 'timezone',
				type: 'string',
				default: 'Europe/Zurich',
				required: true,
				description: 'Timezone for timestamp formatting',
			},
			{
				displayName: 'Time Range',
				name: 'timeRange',
				type: 'options',
				options: [
					{
						name: 'All Time',
						value: 'all',
						description: 'Include all recorded sessions',
					},
					{
						name: 'Today',
						value: 'today',
						description: 'Only today\'s sessions',
					},
					{
						name: 'This Week',
						value: 'week',
						description: 'Sessions from this week',
					},
					{
						name: 'This Month',
						value: 'month',
						description: 'Sessions from this month',
					},
					{
						name: 'Last 7 Days',
						value: 'last7',
						description: 'Sessions from last 7 days',
					},
					{
						name: 'Last 30 Days',
						value: 'last30',
						description: 'Sessions from last 30 days',
					},
				],
				default: 'all',
				description: 'Time range to include in summary',
			},
			{
				displayName: 'Group By',
				name: 'groupBy',
				type: 'options',
				options: [
					{
						name: 'Total Summary',
						value: 'none',
						description: 'Single summary of all sessions',
					},
					{
						name: 'By Day',
						value: 'day',
						description: 'Group sessions by day',
					},
					{
						name: 'By Week',
						value: 'week',
						description: 'Group sessions by week',
					},
					{
						name: 'By Month',
						value: 'month',
						description: 'Group sessions by month',
					},
				],
				default: 'none',
				description: 'How to group the work time sessions',
			},
			{
				displayName: 'Include Session Details',
				name: 'includeDetails',
				type: 'boolean',
				default: true,
				description: 'Whether to include individual session details in output',
			},
			{
				displayName: 'Clear Stored Sessions',
				name: 'clearSessions',
				type: 'boolean',
				default: false,
				description: 'Whether to clear all stored sessions after generating summary',
			},
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const timezone = this.getNodeParameter('timezone', 0) as string;
		const timeRange = this.getNodeParameter('timeRange', 0) as string;
		const groupBy = this.getNodeParameter('groupBy', 0) as string;
		const includeDetails = this.getNodeParameter('includeDetails', 0) as boolean;
		const clearSessions = this.getNodeParameter('clearSessions', 0) as boolean;

		// Get stored sessions from workflow static data
		const staticData = this.getWorkflowStaticData('global') as IWorkTimeStorage;

		if (!staticData.sessions) {
			staticData.sessions = [];
		}

		// Filter sessions by time range
		const filteredSessions = filterSessionsByTimeRange(
			staticData.sessions,
			timeRange,
			timezone,
		);

		// Sort sessions by start time (newest first)
		filteredSessions.sort((a, b) => b.timestamp - a.timestamp);

		const results: INodeExecutionData[] = [];

		if (groupBy === 'none') {
			// Single summary for all sessions
			const summary = calculateSummary(filteredSessions, timezone, includeDetails, timeRange);
			results.push({ json: summary });
		} else {
			// Group sessions
			const grouped = groupSessions(filteredSessions, groupBy, timezone);

			// Sort group keys
			const sortedKeys = Object.keys(grouped).sort().reverse();

			for (const groupKey of sortedKeys) {
				const sessions = grouped[groupKey];
				const summary = calculateSummary(sessions, timezone, includeDetails, timeRange);
				summary.group_key = groupKey;
				summary.group_by = groupBy;
				results.push({ json: summary });
			}
		}

		// Clear sessions if requested
		if (clearSessions) {
			staticData.sessions = [];
		}

		return [results];
	}
}

function filterSessionsByTimeRange(
	sessions: IWorkTimeEntry[],
	timeRange: string,
	timezone: string,
): IWorkTimeEntry[] {
	if (timeRange === 'all') {
		return sessions;
	}

	const now = DateTime.now().setZone(timezone);
	let filterDate: DateTime;

	switch (timeRange) {
		case 'today':
			filterDate = now.startOf('day');
			break;
		case 'week':
			filterDate = now.startOf('week');
			break;
		case 'month':
			filterDate = now.startOf('month');
			break;
		case 'last7':
			filterDate = now.minus({ days: 7 });
			break;
		case 'last30':
			filterDate = now.minus({ days: 30 });
			break;
		default:
			return sessions;
	}

	return sessions.filter((session) => {
		const sessionDate = DateTime.fromISO(session.start, { zone: timezone });
		return sessionDate >= filterDate;
	});
}

function calculateSummary(
	entries: IWorkTimeEntry[],
	timezone: string,
	includeDetails: boolean,
	timeRange: string,
): IWorkTimeSummaryResult {
	const totalSessions = entries.length;
	const totalDurationSeconds = entries.reduce((sum, entry) => sum + entry.duration_seconds, 0);
	const averageDurationSeconds = totalSessions > 0 ? totalDurationSeconds / totalSessions : 0;

	// Find earliest start and latest stop
	let earliestStart = '';
	let latestStop = '';
	let dateRange = '';

	if (entries.length > 0) {
		const sortedByStart = [...entries].sort((a, b) => a.timestamp - b.timestamp);
		earliestStart = sortedByStart[0].start;

		const sortedByStop = [...entries].sort((a, b) => {
			return DateTime.fromISO(a.stop).toMillis() - DateTime.fromISO(b.stop).toMillis();
		});
		latestStop = sortedByStop[sortedByStop.length - 1].stop;

		// Format date range
		const startDate = DateTime.fromISO(earliestStart, { zone: timezone });
		const endDate = DateTime.fromISO(latestStop, { zone: timezone });
		dateRange = `${startDate.toFormat('yyyy-MM-dd')} to ${endDate.toFormat('yyyy-MM-dd')}`;
	}

	const summary: IWorkTimeSummaryResult = {
		total_sessions: totalSessions,
		total_duration_seconds: parseFloat(totalDurationSeconds.toFixed(2)),
		total_duration_human: formatDuration(totalDurationSeconds),
		average_duration_seconds: parseFloat(averageDurationSeconds.toFixed(2)),
		average_duration_human: formatDuration(averageDurationSeconds),
		earliest_start: earliestStart,
		latest_stop: latestStop,
		date_range: dateRange,
		sessions: includeDetails ? entries : [],
		summary_generated_at: DateTime.now().setZone(timezone).toISO() as string,
		timezone,
		time_range_filter: timeRange,
	};

	return summary;
}

function groupSessions(
	entries: IWorkTimeEntry[],
	groupBy: string,
	timezone: string,
): Record<string, IWorkTimeEntry[]> {
	const grouped: Record<string, IWorkTimeEntry[]> = {};

	for (const entry of entries) {
		const date = DateTime.fromISO(entry.start, { zone: timezone });
		let groupKey = '';

		switch (groupBy) {
			case 'day':
				groupKey = date.toFormat('yyyy-MM-dd');
				break;
			case 'week':
				groupKey = `${date.weekYear}-W${date.weekNumber.toString().padStart(2, '0')}`;
				break;
			case 'month':
				groupKey = date.toFormat('yyyy-MM');
				break;
			default:
				groupKey = 'all';
		}

		if (!grouped[groupKey]) {
			grouped[groupKey] = [];
		}
		grouped[groupKey].push(entry);
	}

	return grouped;
}

function formatDuration(seconds: number): string {
	const hours = Math.floor(seconds / 3600);
	const minutes = Math.floor((seconds % 3600) / 60);
	const secs = Math.floor(seconds % 60);

	const parts: string[] = [];

	if (hours > 0) {
		parts.push(`${hours}h`);
	}
	if (minutes > 0) {
		parts.push(`${minutes}m`);
	}
	if (secs > 0 || parts.length === 0) {
		parts.push(`${secs}s`);
	}

	return parts.join(' ');
}
