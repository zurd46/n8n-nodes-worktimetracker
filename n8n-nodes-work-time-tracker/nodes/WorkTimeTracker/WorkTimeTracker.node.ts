import {
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	IWebhookFunctions,
	IWebhookResponseData,
	IDataObject,
} from 'n8n-workflow';
import { DateTime } from 'luxon';

interface ITimestamp {
	formatted: string;
	iso: string;
	milliseconds: number;
}

interface IWorkTimeEntry extends IDataObject {
	start: string;
	stop: string;
	duration_seconds: number;
	duration_human: string;
	timezone: string;
	timestamp: number;
}

interface IWorkTimeData {
	startTimestamp?: ITimestamp;
	sessions?: IWorkTimeEntry[];
}

export class WorkTimeTracker implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'WorkTimeTracker',
		name: 'workTimeTracker',
		icon: 'file:workTimeTracker.svg',
		group: ['trigger'],
		version: 1,
		description: 'Track work time with start/stop webhook triggers and summarize work sessions',
		defaults: {
			name: 'WorkTimeTracker',
		},
		inputs: ['main'],
		outputs: ['main'],
		webhooks: [
			{
				name: 'default',
				httpMethod: 'GET',
				responseMode: 'onReceived',
				path: 'worktime',
			},
		],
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
				displayName: 'Enable Logging',
				name: 'enableLogging',
				type: 'boolean',
				default: true,
				description: 'Console Logging aktivieren (nur für Webhook Trigger)',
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
				description: 'Einzelne Sessions im Output anzeigen (nur für manuelle Ausführung)',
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
			dateRange = `${startDate.toFormat('yyyy-MM-dd')} bis ${endDate.toFormat('yyyy-MM-dd')}`;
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

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const timezone = this.getNodeParameter('timezone', 0) as string;
		const enableLogging = this.getNodeParameter('enableLogging', 0) as boolean;

		const req = this.getRequestObject();
		const path = req.path as string;

		// Determine if this is start or stop based on URL path
		const isStart = path.includes('/start');
		const isStop = path.includes('/stop');

		// Get workflow static data for persistent storage
		const staticData = this.getWorkflowStaticData('global') as IWorkTimeData;

		if (isStart) {
			return handleStart(staticData, timezone, enableLogging);
		} else if (isStop) {
			return handleStop(staticData, timezone, enableLogging);
		} else {
			// Default endpoint without /start or /stop
			return {
				workflowData: [
					[
						{
							json: {
								error: 'Invalid endpoint. Use /worktime/start or /worktime/stop',
								validEndpoints: ['/worktime/start', '/worktime/stop'],
							},
						},
					],
				],
			};
		}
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

function handleStart(
	staticData: IWorkTimeData,
	timezone: string,
	enableLogging: boolean,
): IWebhookResponseData {
	const timestamp = createTimestamp(timezone);
	const now = DateTime.now().setZone(timezone);

	// Store start timestamp in static data
	staticData.startTimestamp = timestamp;

	if (enableLogging) {
		console.log(`[WorkTimeTracker] Start: ${timestamp.formatted}`);
	}

	const responseData: IDataObject = {
		action: 'start',
		date: now.toFormat('dd.MM.yyyy'),
		time: now.toFormat('HH:mm:ss'),
		timestamp: timestamp.formatted,
		iso: timestamp.iso,
		timezone,
	};

	return {
		workflowData: [
			[
				{
					json: responseData,
				},
			],
		],
	};
}

function handleStop(
	staticData: IWorkTimeData,
	timezone: string,
	enableLogging: boolean,
): IWebhookResponseData {
	const stopTimestamp = createTimestamp(timezone);
	const now = DateTime.now().setZone(timezone);

	if (!staticData.startTimestamp) {
		return {
			workflowData: [
				[
					{
						json: {
							error: 'No start timestamp found. Call /worktime/start first.',
							action: 'stop',
							date: now.toFormat('dd.MM.yyyy'),
							time: now.toFormat('HH:mm:ss'),
							stop: stopTimestamp.formatted,
						},
					},
				],
			],
		};
	}

	const startTimestamp = staticData.startTimestamp;

	// Calculate duration
	const durationMs = stopTimestamp.milliseconds - startTimestamp.milliseconds;
	const durationSeconds = durationMs / 1000;
	const durationHuman = formatDuration(durationSeconds);

	if (enableLogging) {
		console.log(`[WorkTimeTracker] Stop: ${stopTimestamp.formatted}`);
		console.log(
			`[WorkTimeTracker] Duration: ${durationHuman} (${durationSeconds.toFixed(2)}s)`,
		);
	}

	const startDateTime = DateTime.fromMillis(startTimestamp.milliseconds, { zone: timezone });

	const summary: IDataObject = {
		action: 'stop',
		date: now.toFormat('dd.MM.yyyy'),
		time: now.toFormat('HH:mm:ss'),
		start_date: startDateTime.toFormat('dd.MM.yyyy'),
		start_time: startDateTime.toFormat('HH:mm:ss'),
		start_timestamp: startTimestamp.formatted,
		stop_timestamp: stopTimestamp.formatted,
		duration_seconds: parseFloat(durationSeconds.toFixed(2)),
		duration_human: durationHuman,
		timezone,
	};

	// Save session to persistent storage
	if (!staticData.sessions) {
		staticData.sessions = [];
	}

	const sessionEntry: IWorkTimeEntry = {
		start: startTimestamp.formatted,
		stop: stopTimestamp.formatted,
		duration_seconds: parseFloat(durationSeconds.toFixed(2)),
		duration_human: durationHuman,
		timezone,
		timestamp: startTimestamp.milliseconds,
	};

	staticData.sessions.push(sessionEntry);

	// Clear start timestamp after stop
	delete staticData.startTimestamp;

	return {
		workflowData: [
			[
				{
					json: summary,
				},
			],
		],
	};
}

function createTimestamp(timezone: string): ITimestamp {
	const now = DateTime.now().setZone(timezone);

	// Format: "2025-11-21 12:30:14.532 +01:00"
	const formatted = now.toFormat('yyyy-MM-dd HH:mm:ss.SSS ZZ');
	const iso = now.toISO() as string;
	const milliseconds = now.toMillis();

	return {
		formatted,
		iso,
		milliseconds,
	};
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
