// Permet d'importer le code partagé avec le Worker (../shared : parseur RSS, liste des médias).
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.watchFolders = [path.resolve(__dirname, '../shared')];

module.exports = config;
