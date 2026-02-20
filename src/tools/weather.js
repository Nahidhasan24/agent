module.exports = {
  name: "get_weather",
  description: "Get weather for a city",
  run: async (city) => {
    return `Weather in ${city} is sunny ☀️ (demo data)`;
  },
};
