import {AppRegistry, LogBox} from 'react-native';
import {App} from './src/App';
import {name as appName} from './app.json';

// Amazon's template: nested Text warnings come up on Vega for no fault of the app.
LogBox.ignoreAllLogs();

AppRegistry.registerComponent(appName, () => App);
