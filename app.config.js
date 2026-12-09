const versionInfo = require('./version.json');

module.exports = ({ config }) => {
  const existingPerms = config.android?.permissions || [];
  const requiredPerms = [
    'BIND_NOTIFICATION_LISTENER_SERVICE',
    'android.permission.REQUEST_INSTALL_PACKAGES',
    'android.permission.READ_MEDIA_IMAGES',
    'android.permission.READ_MEDIA_VIDEO',
    'android.permission.READ_EXTERNAL_STORAGE',
    'android.permission.MANAGE_EXTERNAL_STORAGE',
  ];
  const mergedPerms = Array.from(new Set([...existingPerms, ...requiredPerms]));

  return {
    ...config,
    version: versionInfo.versionName,
    android: {
      ...config.android,
      versionCode: versionInfo.versionCode,
      permissions: mergedPerms,
    },
  };
};
