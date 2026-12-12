// The app's own Turbo Module (kepler/, the app tunnel). Vega's build reads it from here: it refuses an autolink
// section in package.json.
module.exports = {
  dependency: {
    platforms: {
      kepler: {
        autolink: {
          'app.reelhouse.android.rhtunnel': {
            libraryName: 'libRhTunnel.so',
            provider: 'application',
            linkDynamic: true,
            turbomodules: ['RhTunnel'],
          },
        },
      },
    },
  },
};
