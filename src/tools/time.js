module.exports = {
  name: "get_time",
  description: "Get current server time",
  run: async () => {
    return new Date().toString();
  },
};
