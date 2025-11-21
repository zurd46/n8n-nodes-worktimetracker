# @zurdai/n8n-nodes-worktime

A comprehensive n8n community node for tracking work time with start/stop triggers, automatic duration calculation, and persistent storage.

## Purpose

The **WorkTimeTracker** node provides a simple yet powerful way to track work sessions directly within n8n workflows. It exposes webhook endpoints that can be triggered via GET requests to start and stop time tracking, automatically calculating durations and formatting timestamps with timezone support.

### Key Features

- ⏱️ **Start/Stop Triggers**: Simple GET endpoints for starting and stopping time tracking
- 🌍 **Timezone Support**: Full timezone-aware timestamps using Luxon
- 📊 **Duration Calculation**: Automatic calculation of work duration in seconds and human-readable format
- 💾 **Persistent Storage**: Uses n8n's workflow static data for reliable timestamp storage
- 📝 **Structured JSON Output**: Clean, typed JSON responses for easy integration
- 🔧 **Flexible Output Modes**: Choose between start-only, stop-only, or complete JSON summary

## Installation

### Option 1: Community Nodes (Recommended)

1. Open your n8n instance
2. Go to **Settings** → **Community Nodes**
3. Click **Install a community node**
4. Enter: `@zurdai/n8n-nodes-worktime`
5. Click **Install**

### Option 2: Manual Installation

```bash
# Navigate to your n8n installation directory
cd ~/.n8n

# Install the package
npm install @zurdai/n8n-nodes-worktime

# Restart n8n
n8n restart
```

### Option 3: Development Installation

```bash
# Clone the repository
git clone https://github.com/zurd46/n8n-nodes-worktime.git
cd n8n-nodes-worktime

# Install dependencies
npm install

# Build the node
npm run build

# Link for local development
npm link

# In your n8n installation directory
cd ~/.n8n
npm link @zurdai/n8n-nodes-worktime

# Restart n8n
n8n restart
```

## Usage

### 1. Add the Node to Your Workflow

1. Create a new workflow in n8n
2. Add a **WorkTimeTracker** node
3. The node will automatically create webhook endpoints

### 2. Configure the Node

**Parameters:**

- **Timezone**: Set your preferred timezone (default: `Europe/Zurich`)
  - Examples: `Europe/Zurich`, `America/New_York`, `Asia/Tokyo`
- **Enable Logging**: Toggle console logging for debugging
- **Select Output**: Choose output mode:
  - **Start Only**: Output data only when start is triggered
  - **Stop Only**: Output data only when stop is triggered
  - **JSON Summary**: Complete summary with duration on stop (recommended)

### 3. Webhook Endpoints

Once the workflow is active, the node exposes two GET endpoints:

#### Start Endpoint
```
GET https://your-n8n-instance.com/webhook/worktime/start
```

**Response:**
```json
{
  "action": "start",
  "timestamp": "2025-11-21 12:30:14.532 +01:00",
  "iso": "2025-11-21T12:30:14.532+01:00",
  "timezone": "Europe/Zurich"
}
```

#### Stop Endpoint
```
GET https://your-n8n-instance.com/webhook/worktime/stop
```

**Response (JSON Summary mode):**
```json
{
  "start": "2025-11-21 12:30:14.532 +01:00",
  "stop": "2025-11-21 14:02:55.201 +01:00",
  "duration_seconds": 5560.67,
  "duration_human": "1h 32m 40s",
  "timezone": "Europe/Zurich"
}
```

## Example Workflow

### Basic Time Tracking

```
[WorkTimeTracker (Webhook)]
    ↓ (on stop trigger)
[Save to Database]
    ↓
[Send Email Summary]
```

### Advanced Example with Slack Integration

1. **WorkTimeTracker** node (JSON Summary mode)
2. **IF** node (check if duration > 4 hours)
3. **Slack** node (send notification with work summary)
4. **Google Sheets** node (append row with time data)

### Sample Workflow JSON

```json
{
  "nodes": [
    {
      "parameters": {
        "timezone": "Europe/Zurich",
        "enableLogging": true,
        "outputMode": "jsonSummary"
      },
      "name": "WorkTimeTracker",
      "type": "n8n-nodes-base.workTimeTracker",
      "typeVersion": 1,
      "position": [250, 300],
      "webhookId": "your-webhook-id"
    }
  ]
}
```

## How Time is Stored

### Persistent Storage

The node uses n8n's **workflow static data** with global scope to ensure timestamps persist across workflow executions:

```typescript
const staticData = this.getWorkflowStaticData('global');
staticData.startTimestamp = {
  formatted: "2025-11-21 12:30:14.532 +01:00",
  iso: "2025-11-21T12:30:14.532+01:00",
  milliseconds: 1732188614532
};
```

### Data Structure

Each timestamp includes:
- **formatted**: Human-readable format with milliseconds and timezone offset
- **iso**: ISO 8601 format for programmatic use
- **milliseconds**: Unix timestamp in milliseconds for precise calculations

### Duration Calculation

Duration is calculated by subtracting start timestamp from stop timestamp:

```typescript
const durationMs = stopTimestamp.milliseconds - startTimestamp.milliseconds;
const durationSeconds = durationMs / 1000;
```

## Integration with n8n Database

While the node outputs structured data that can be consumed by downstream nodes, you can easily save work logs to a database:

### Option 1: Using HTTP Request Node
Connect the WorkTimeTracker output to an HTTP Request node pointing to your API endpoint.

### Option 2: Using Database Nodes
Connect to **Postgres**, **MySQL**, or **MongoDB** nodes to insert records:

```sql
INSERT INTO work_time_logs (start_time, stop_time, duration_seconds, duration_human, timezone, created_at)
VALUES (
  '{{ $json.start }}',
  '{{ $json.stop }}',
  {{ $json.duration_seconds }},
  '{{ $json.duration_human }}',
  '{{ $json.timezone }}',
  NOW()
);
```

### Option 3: Using Google Sheets
Append rows directly to a spreadsheet for simple tracking.

## API Reference

### Output Schema (JSON Summary)

```typescript
interface IWorkTimeSummary {
  start: string;              // "2025-11-21 12:30:14.532 +01:00"
  stop: string;               // "2025-11-21 14:02:55.201 +01:00"
  duration_seconds: number;   // 5560.67
  duration_human: string;     // "1h 32m 40s"
  timezone: string;           // "Europe/Zurich"
}
```

## Troubleshooting

### "No start timestamp found" Error

**Cause**: Stop endpoint was called before start endpoint.

**Solution**: Always call `/worktime/start` before `/worktime/stop`.

### Timezone Not Working

**Cause**: Invalid timezone identifier.

**Solution**: Use valid IANA timezone names (e.g., `Europe/Zurich`, not `CET`).

### Webhook Not Responding

**Cause**: Workflow is not active.

**Solution**: Ensure the workflow containing the WorkTimeTracker node is activated.

## Development

### Building from Source

```bash
npm install
npm run build
```

### Running in Development Mode

```bash
npm run dev
```

### Linting

```bash
npm run lint
npm run lintfix
```

## Technical Details

- **Language**: TypeScript (strict mode)
- **Dependencies**: Luxon for timezone handling
- **n8n API Version**: 1
- **Node Type**: Webhook trigger
- **HTTP Method**: GET

## License

MIT

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

## Support

For issues and feature requests, please visit:
https://github.com/zurd46/n8n-nodes-worktime/issues

## Author

**zurdai**

## Changelog

### 1.0.0 (2025-11-21)

- Initial release
- Start/Stop webhook triggers
- Timezone-aware timestamps
- Duration calculation
- Multiple output modes
- Persistent storage using workflow static data
