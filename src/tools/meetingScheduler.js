const meetings = new Map();

function parseDateTime(text) {
  const now = new Date();
  const lower = text.toLowerCase();

  const timeMatch = lower.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i);
  if (!timeMatch) {
    return null;
  }

  let hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2] || 0);
  const meridian = timeMatch[3].toLowerCase();

  if (meridian === "pm" && hour < 12) {
    hour += 12;
  }
  if (meridian === "am" && hour === 12) {
    hour = 0;
  }

  const target = new Date(now);

  if (lower.includes("tomorrow")) {
    target.setDate(target.getDate() + 1);
  }

  target.setSeconds(0);
  target.setMilliseconds(0);
  target.setHours(hour, minute, 0, 0);

  return target;
}

function parseMeetingTitle(text) {
  const match = text.match(
    /meeting(?:\s+with)?\s+(.+?)(?:\s+(?:at|on|today|tomorrow)\b|$)/i,
  );
  if (!match) {
    return "Meeting";
  }

  const title = match[1].trim();
  return title.length > 2 ? title : "Meeting";
}

function createMeeting(userId, text) {
  const when = parseDateTime(text);
  if (!when) {
    return {
      ok: false,
      message:
        "I need a time with AM/PM. Example: set meeting with team today 1:30AM",
    };
  }

  const title = parseMeetingTitle(text);
  const list = meetings.get(userId) || [];

  const meeting = {
    id: `${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    title,
    when: when.toISOString(),
    createdAt: new Date().toISOString(),
  };

  list.push(meeting);
  list.sort((a, b) => new Date(a.when) - new Date(b.when));
  meetings.set(userId, list);

  return {
    ok: true,
    meeting,
    message: `✅ Meeting set: ${title} at ${new Date(meeting.when).toString()}`,
  };
}

function listMeetings(userId) {
  const list = meetings.get(userId) || [];
  if (!list.length) {
    return "No meetings scheduled yet.";
  }

  const lines = list.map(
    (m, index) => `${index + 1}. ${m.title} — ${new Date(m.when).toString()}`,
  );

  return ["📅 Your meetings:", ...lines].join("\n");
}

module.exports = {
  name: "meeting_scheduler",
  description: "Create and list scheduled meetings",
  createMeeting,
  listMeetings,
};
