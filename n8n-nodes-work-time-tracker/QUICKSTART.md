# Quick Start Guide - WorkTimeTracker Node

## 🚀 5-Minute Setup

### Step 1: Install Dependencies

```bash
cd n8n-nodes-work-time-tracker
npm install
```

### Step 2: Build the Node

```bash
npm run build
```

This compiles TypeScript and copies the SVG icon to the dist folder.

### Step 3: Link for Development

```bash
# In the project directory
npm link

# In your n8n installation directory (usually ~/.n8n)
cd ~/.n8n
npm link @zurdai/n8n-nodes-worktime
```

### Step 4: Restart n8n

```bash
n8n restart
```

## 📝 First Workflow

1. **Create a new workflow** in n8n
2. **Add WorkTimeTracker node** (search for "WorkTimeTracker")
3. **Configure settings**:
   - Timezone: `Europe/Zurich` (or your timezone)
   - Enable Logging: `true`
   - Select Output: `JSON Summary`
4. **Activate the workflow**
5. **Copy the webhook URLs** (displayed in the node)

## 🧪 Test It

### Start Timer
```bash
curl http://localhost:5678/webhook/worktime/start
```

**Response:**
```json
{
  "action": "start",
  "timestamp": "2025-11-21 14:30:15.123 +01:00",
  "iso": "2025-11-21T14:30:15.123+01:00",
  "timezone": "Europe/Zurich"
}
```

### Stop Timer (after some time)
```bash
curl http://localhost:5678/webhook/worktime/stop
```

**Response:**
```json
{
  "start": "2025-11-21 14:30:15.123 +01:00",
  "stop": "2025-11-21 16:15:42.456 +01:00",
  "duration_seconds": 6327.33,
  "duration_human": "1h 45m 27s",
  "timezone": "Europe/Zurich"
}
```

## 🔗 Integration Examples

### Save to Database

Add a **Postgres** node after WorkTimeTracker:

```sql
INSERT INTO work_logs (start_time, end_time, duration_sec, duration_text)
VALUES (
  '{{ $json.start }}',
  '{{ $json.stop }}',
  {{ $json.duration_seconds }},
  '{{ $json.duration_human }}'
);
```

### Send to Slack

Add a **Slack** node:

```
Work session completed!
⏱️ Duration: {{ $json.duration_human }}
📅 From: {{ $json.start }}
📅 To: {{ $json.stop }}
```

### Append to Google Sheets

Add a **Google Sheets** node with "Append" operation:
- Column A: `{{ $json.start }}`
- Column B: `{{ $json.stop }}`
- Column C: `{{ $json.duration_seconds }}`
- Column D: `{{ $json.duration_human }}`

## 🐛 Troubleshooting

### Node not appearing in n8n

**Check:**
```bash
# Verify link
ls -la ~/.n8n/node_modules/@zurdai/

# Check n8n logs
n8n start --log-level debug
```

### Build errors

**Solution:**
```bash
# Clean and rebuild
rm -rf dist node_modules
npm install
npm run build
```

### Webhook not working

1. Ensure workflow is **activated** (toggle in top right)
2. Check the webhook path includes `/start` or `/stop`
3. Verify n8n is running and accessible

## 📚 Next Steps

- Read the full [README.md](./README.md)
- Check [package.json](./package.json) for all available scripts
- Explore the [WorkTimeTracker.node.ts](./nodes/WorkTimeTracker/WorkTimeTracker.node.ts) implementation

## 🎯 Common Use Cases

1. **Personal Time Tracking**: Bind to keyboard shortcuts
2. **Project Time Logs**: Integrate with project management tools
3. **Billing & Invoicing**: Export to accounting software
4. **Team Analytics**: Aggregate multiple trackers
5. **Pomodoro Timer**: Add 25-minute automated stop trigger

## 📦 Publishing to npm

```bash
# Login to npm
npm login

# Publish (must be a member of @zurdai org)
npm publish --access public
```

## 💡 Tips

- Use **production webhook URLs** when deploying
- Set appropriate **timezone** for your location
- Enable **logging** during development
- Use **JSON Summary** mode for full data output
- Connect to multiple downstream nodes for automation

---

**Need help?** Check the [full README](./README.md) or open an issue on GitHub.
