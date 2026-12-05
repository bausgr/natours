// 1. Uncaught exceptions: the process is in an unknown state, so log and exit.
// (Node docs: it is not safe to resume after 'uncaughtException'.) A process
// manager (nodemon, Docker, PM2, the host) restarts the app.
process.on('uncaughtException', (err) => {
  console.error('UNCAUGHT EXCEPTION! 💥 Shutting down...', err);
  process.exit(1);
});

// 2. Unhandled promise rejections: logged, the process keeps running
process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise);
  console.error('Reason:', reason);
});

// Check the environment before anything else uses it. The app is imported
// only afterwards (dynamic import), because some modules read process.env
// when they load.
const { checkEnv } = await import('./config/env.js');

const envProblems = checkEnv();
if (envProblems.length > 0) {
  console.error(
    `Cannot start: fix these in .env (see .env.example):\n- ${envProblems.join('\n- ')}`,
  );
  process.exit(1);
}

const { default: dbConnect } = await import('./config/db.js');
const { default: app } = await import('./app.js');

const port = process.env.PORT || 3000;

// Connect to database BEFORE starting server (dbConnect exits on failure)
await dbConnect();
app.listen(port, () => {
  console.log(`App running on port ${port}...`);
});
