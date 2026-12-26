const port = process.env.PORT;
if (port !== '3999') {
  console.log(`[SERVER] VideoAI HTTP server ready at http://${process.env.HOST}:${port}`);
}
const timer = setInterval(() => {}, 1000);
process.on('SIGTERM', () => {
  clearInterval(timer);
  process.exit(0);
});
