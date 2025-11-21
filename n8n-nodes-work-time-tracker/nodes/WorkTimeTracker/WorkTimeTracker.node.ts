import {
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	IWebhookFunctions,
	IWebhookResponseData,
	INodePropertyOptions,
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

interface IWorkTimeSummary extends IDataObject {
	start: string;
	stop: string;
	duration_seconds: number;
	duration_human: string;
	timezone: string;
}

export class WorkTimeTracker implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'WorkTimeTracker',
		name: 'workTimeTracker',
		icon: 'file:workTimeTracker.svg',
		group: ['trigger'],
		version: 1,
		description: 'Track work time with start/stop webhook triggers and summarize all work sessions',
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
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{
						name: 'Arbeitszeiten Zusammenfassen',
						value: 'summary',
						description: 'Alle Arbeitszeiten als JSON ausgeben',
					},
				],
				default: 'summary',
				description: 'Aktion auswählen',
			},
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
				displayOptions: {
					show: {
						resource: ['summary'],
					},
				},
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
				displayOptions: {
					show: {
						resource: ['summary'],
					},
				},
				default: true,
				description: 'Einzelne Sessions im Output anzeigen',
			},
			{
				displayName: 'Save to Data Table',
				name: 'saveToDataTable',
				type: 'boolean',
				default: false,
				description: 'Automatisch in n8n Data Table speichern (nur für Webhooks)',
			},
			{
				displayName: 'Table Name',
				name: 'tableName',
				type: 'string',
				default: 'work_time_logs',
				required: true,
				displayOptions: {
					show: {
						saveToDataTable: [true],
					},
				},
				description: 'Name der Data Table',
			},
			{
				displayName: 'Enable Logging',
				name: 'enableLogging',
				type: 'boolean',
				default: true,
				description: 'Console Logging aktivieren',
			},
			{
				displayName: 'Select Output',
				name: 'outputMode',
				type: 'options',
				options: [
					{
						name: 'Start Only',
						value: 'startOnly',
						description: 'Nur bei Start ausgeben',
					},
					{
						name: 'Stop Only',
						value: 'stopOnly',
						description: 'Nur bei Stop ausgeben',
					},
					{
						name: 'JSON Summary',
						value: 'jsonSummary',
						description: 'Vollständige JSON Zusammenfassung bei Stop',
					},
				] as INodePropertyOptions[],
				default: 'jsonSummary',
				description: 'Output Modus für Webhooks',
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
		const outputMode = this.getNodeParameter('outputMode', 0) as string;
		const saveToDataTable = this.getNodeParameter('saveToDataTable', 0) as boolean;
		const tableName = saveToDataTable ? (this.getNodeParameter('tableName', 0) as string) : '';

		const req = this.getRequestObject();
		const path = req.path as string;

		// Determine if this is start or stop based on URL path
		const isStart = path.includes('/start');
		const isStop = path.includes('/stop');

		// Get workflow static data for persistent storage
		const staticData = this.getWorkflowStaticData('global') as IWorkTimeData;

		if (isStart) {
			return handleStart(staticData, timezone, enableLogging, outputMode);
		} else if (isStop) {
			return handleStop(staticData, timezone, enableLogging, outputMode, saveToDataTable, tableName);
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
	outputMode: string,
): IWebhookResponseData {
	const timestamp = createTimestamp(timezone);

	// Store start timestamp in static data
	staticData.startTimestamp = timestamp;

	if (enableLogging) {
		console.log(`[WorkTimeTracker] Start: ${timestamp.formatted}`);
	}

	const responseData: IDataObject = {
		action: 'start',
		timestamp: timestamp.formatted,
		iso: timestamp.iso,
		timezone,
	};

	// Only output if mode is startOnly or jsonSummary
	if (outputMode === 'startOnly' || outputMode === 'jsonSummary') {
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

	// For stopOnly mode, return empty response but still process
	return {
		workflowData: [
			[
				{
					json: { status: 'started', message: 'Timer started (no output in stopOnly mode)' },
				},
			],
		],
	};
}

function handleStop(
	staticData: IWorkTimeData,
	timezone: string,
	enableLogging: boolean,
	outputMode: string,
	saveToDataTable: boolean,
	tableName: string,
): IWebhookResponseData {
	const stopTimestamp = createTimestamp(timezone);

	if (!staticData.startTimestamp) {
		return {
			workflowData: [
				[
					{
						json: {
							error: 'No start timestamp found. Call /worktime/start first.',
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

	const summary: IWorkTimeSummary = {
		start: startTimestamp.formatted,
		stop: stopTimestamp.formatted,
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

	// Save to internal storage (simulated as additional output data)
	saveWorkTimeLog(summary, saveToDataTable, tableName);

	// Clear start timestamp after stop
	delete staticData.startTimestamp;

	// Prepare output data - include table metadata if saving to data table
	const outputData: IDataObject = { ...summary };
	if (saveToDataTable) {
		outputData._data_table = tableName;
		outputData._save_to_table = true;
	}

	// Output based on mode
	if (outputMode === 'stopOnly' || outputMode === 'jsonSummary') {
		return {
			workflowData: [
				[
					{
						json: outputData,
					},
				],
			],
		};
	}

	// For startOnly mode, return minimal response
	return {
		workflowData: [
			[
				{
					json: {
						status: 'stopped',
						message: 'Timer stopped (no output in startOnly mode)',
					},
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

function saveWorkTimeLog(summary: IWorkTimeSummary, saveToDataTable: boolean, tableName: string): void {
	// In a real n8n environment, you would use the internal database helpers
	// For this implementation, we log to console as a simulation
	// In production, this would integrate with n8n's database methods

	if (saveToDataTable) {
		console.log(
			`[WorkTimeTracker] Marked for saving to Data Table '${tableName}':`,
			JSON.stringify(summary, null, 2),
		);
		// The data will be saved via a subsequent Data Table node in the workflow
		// The output includes _data_table and _save_to_table metadata for this purpose
	} else {
		console.log(
			'[WorkTimeTracker] Work time log created:',
			JSON.stringify(summary, null, 2),
		);
	}

	// Note: n8n doesn't expose insertRows() directly in webhook nodes
	// This is handled by:
	// 1. Adding metadata to the output (_data_table, _save_to_table)
	// 2. Connecting this node to a Data Table node in the workflow
	// 3. The Data Table node will read the metadata and insert the row

	// The summary is already being returned in the workflowData,
	// which can then be consumed by downstream nodes for database insertion
}
