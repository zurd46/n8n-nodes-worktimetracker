import {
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

interface IWorkTimeData {
	startTimestamp?: ITimestamp;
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
		description: 'Track work time with start/stop triggers and automatic duration calculation',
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
				description: 'Whether to log start/stop events to console',
			},
			{
				displayName: 'Select Output',
				name: 'outputMode',
				type: 'options',
				options: [
					{
						name: 'Start Only',
						value: 'startOnly',
						description: 'Only output data when start is triggered',
					},
					{
						name: 'Stop Only',
						value: 'stopOnly',
						description: 'Only output data when stop is triggered',
					},
					{
						name: 'JSON Summary',
						value: 'jsonSummary',
						description: 'Output complete JSON summary with duration on stop',
					},
				] as INodePropertyOptions[],
				default: 'jsonSummary',
				description: 'What type of output to return',
			},
		],
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const timezone = this.getNodeParameter('timezone', 0) as string;
		const enableLogging = this.getNodeParameter('enableLogging', 0) as boolean;
		const outputMode = this.getNodeParameter('outputMode', 0) as string;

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
			return handleStop(staticData, timezone, enableLogging, outputMode);
		} else {
			// Default endpoint without /start or /stop
			return {
				workflowData: [
					[
						{
							json: {
								error: 'Invalid endpoint. Use /worktime/start or /worktime/stop',
								validEndpoints: [
									'/worktime/start',
									'/worktime/stop',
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
		console.log(`[WorkTimeTracker] Duration: ${durationHuman} (${durationSeconds.toFixed(2)}s)`);
	}

	const summary: IWorkTimeSummary = {
		start: startTimestamp.formatted,
		stop: stopTimestamp.formatted,
		duration_seconds: parseFloat(durationSeconds.toFixed(2)),
		duration_human: durationHuman,
		timezone,
	};

	// Save to internal storage (simulated as additional output data)
	saveWorkTimeLog(summary);

	// Clear start timestamp after stop
	delete staticData.startTimestamp;

	// Output based on mode
	if (outputMode === 'stopOnly' || outputMode === 'jsonSummary') {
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

	// For startOnly mode, return minimal response
	return {
		workflowData: [
			[
				{
					json: { status: 'stopped', message: 'Timer stopped (no output in startOnly mode)' },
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

function saveWorkTimeLog(summary: IWorkTimeSummary): void {
	// In a real n8n environment, you would use the internal database helpers
	// For this implementation, we log to console as a simulation
	// In production, this would integrate with n8n's database methods

	console.log('[WorkTimeTracker] Saving to work_time_logs:', JSON.stringify(summary, null, 2));

	// Note: n8n doesn't expose insertRows() directly in webhook nodes
	// This would typically be handled by:
	// 1. Outputting data to a subsequent "Save to Database" node in the workflow
	// 2. Using n8n's built-in data storage mechanisms
	// 3. Connecting to an external database through another node

	// The summary is already being returned in the workflowData,
	// which can then be consumed by downstream nodes for database insertion
}
