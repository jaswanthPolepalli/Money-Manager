package com.jaswanth.moneymanager;

import com.getcapacitor.BridgeActivity;

/**
 * Lite-flavor MainActivity.
 *
 * No SMS plugin is registered: the lite build ships without READ_SMS /
 * RECEIVE_SMS permissions so it can be sideloaded without tripping Play
 * Protect's high-risk-permission heuristic on Android 14+.
 */
public class MainActivity extends BridgeActivity {
}
