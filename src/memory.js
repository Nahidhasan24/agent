const conversations = new Map();
const userState = new Map();

function addMessage(userId, role, content) {
  if (!conversations.has(userId)) {
    conversations.set(userId, []);
  }
  conversations.get(userId).push({ role, content });
}

function getHistory(userId) {
  return conversations.get(userId) || [];
}

function getState(userId) {
  return userState.get(userId) || {};
}

function setState(userId, partialState) {
  const current = userState.get(userId) || {};
  userState.set(userId, { ...current, ...partialState });
}

function clearState(userId, key) {
  if (!userState.has(userId)) {
    return;
  }

  if (!key) {
    userState.delete(userId);
    return;
  }

  const current = userState.get(userId) || {};
  delete current[key];
  userState.set(userId, current);
}

module.exports = { addMessage, getHistory, getState, setState, clearState };
