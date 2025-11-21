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
		inputs: [],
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
				description: 'Console Logging aktivieren',
			},
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		// This is a webhook trigger node, execution happens via webhook
		return [[{ json: { message: 'Use webhook endpoints /worktime/start or /worktime/stop' } }]];
	}

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const timezone = this.getNodeParameter('timezone', 0) as string;
		const enableLogging = this.getNodeParameter('enableLogging', 0) as boolean;

		const req = this.getRequestObject();
		const path = req.path as string;
		const query = req.query as { action?: string };

		// Determine if this is start or stop based on URL path OR query parameter
		const isStart = path.includes('/start') || query.action === 'start';
		const isStop = path.includes('/stop') || query.action === 'stop';

		// Get workflow static data for persistent storage
		const staticData = this.getWorkflowStaticData('global') as IWorkTimeData;

		if (isStart) {
			return handleStart(staticData, timezone, enableLogging);
		} else if (isStop) {
			return handleStop(staticData, timezone, enableLogging);
		} else {
			// Default endpoint without action
			return {
				workflowData: [
					[
						{
							json: {
								error: 'Invalid endpoint. Use /worktime/start, /worktime/stop or add ?action=start or ?action=stop',
								validEndpoints: [
									'/worktime/start',
									'/worktime/stop',
									'/worktime?action=start',
									'/worktime?action=stop',
								],
							},
						},
					],
				],
			};
		}
	}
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
