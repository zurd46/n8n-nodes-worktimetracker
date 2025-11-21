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
	timestamp: number;
}

interface IWorkTimeData {
	sessions?: IWorkTimeEntry[];
}

export class WorkTimeSessions implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Work Time Sessions',
		name: 'workTimeSessions',
		icon: 'file:workTimeSessions.svg',
		group: ['transform'],
		version: 1,
		description: 'Get all work time sessions with filtering and summary',
		defaults: {
			name: 'Work Time Sessions',
		},
		inputs: ['main'],
		outputs: ['main'],
		properties: [
			{
				displayName: 'Timezone',
				name: 'timezone',
				type: 'string',
				default: 'Europe/Zurich',
				required: true,
				description: 'Timezone for timestamp formatting (e.g., Europe/Zurich, America/New_York)',
			},
			{
				displayName: 'Time Range',
				name: 'timeRange',
				type: 'options',
				options: [
					{
						name: 'Alle',
						value: 'all',
						description: 'Alle Arbeitszeiten',
					},
					{
						name: 'Heute',
						value: 'today',
						description: 'Nur heute',
					},
					{
						name: 'Diese Woche',
						value: 'week',
						description: 'Diese Woche',
					},
					{
						name: 'Diesen Monat',
						value: 'month',
						description: 'Diesen Monat',
					},
				],
				default: 'all',
				description: 'Zeitraum für Zusammenfassung',
			},
			{
				displayName: 'Include Session Details',
				name: 'includeDetails',
				type: 'boolean',
				default: true,
				description: 'Einzelne Sessions im Output anzeigen',
			},
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const timezone = this.getNodeParameter('timezone', 0) as string;
		const timeRange = this.getNodeParameter('timeRange', 0) as string;
		const includeDetails = this.getNodeParameter('includeDetails', 0) as boolean;

		// Get workflow static data
		const staticData = this.getWorkflowStaticData('global') as IWorkTimeData;

		if (!staticData.sessions) {
			staticData.sessions = [];
		}

		// Filter sessions by time range
		const filteredSessions = filterSessionsByTimeRange(
			staticData.sessions,
			timeRange,
			timezone,
		);

		// Calculate summary
		const totalSessions = filteredSessions.length;
		const totalDurationSeconds = filteredSessions.reduce(
			(sum, entry) => sum + entry.duration_seconds,
			0,
		);
		const averageDurationSeconds =
			totalSessions > 0 ? totalDurationSeconds / totalSessions : 0;

		let earliestStart = '';
		let latestStop = '';
		let dateRange = '';

		if (filteredSessions.length > 0) {
			const sortedByStart = [...filteredSessions].sort((a, b) => a.timestamp - b.timestamp);
			earliestStart = sortedByStart[0].start;

			const sortedByStop = [...filteredSessions].sort((a, b) => {
				return (
					DateTime.fromISO(a.stop).toMillis() - DateTime.fromISO(b.stop).toMillis()
				);
			});
			latestStop = sortedByStop[sortedByStop.length - 1].stop;

			const startDate = DateTime.fromISO(earliestStart, { zone: timezone });
			const endDate = DateTime.fromISO(latestStop, { zone: timezone });
			dateRange = `${startDate.toFormat('dd.MM.yyyy')} bis ${endDate.toFormat('dd.MM.yyyy')}`;
		}

		const summary: IDataObject = {
			total_sessions: totalSessions,
			total_duration_seconds: parseFloat(totalDurationSeconds.toFixed(2)),
			total_duration_human: formatDuration(totalDurationSeconds),
			average_duration_seconds: parseFloat(averageDurationSeconds.toFixed(2)),
			average_duration_human: formatDuration(averageDurationSeconds),
			earliest_start: earliestStart,
			latest_stop: latestStop,
			date_range: dateRange,
			sessions: includeDetails ? filteredSessions : [],
			summary_generated_at: DateTime.now().setZone(timezone).toISO(),
			timezone,
			time_range_filter: timeRange,
		};

		return [[{ json: summary }]];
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
		default:
			return sessions;
	}

	return sessions.filter((session) => {
		const sessionDate = DateTime.fromISO(session.start, { zone: timezone });
		return sessionDate >= filterDate;
	});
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
