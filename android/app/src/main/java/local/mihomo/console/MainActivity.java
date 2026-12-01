package local.mihomo.console;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(android.os.Bundle state) {
        registerPlugin(ControllerVault.class);
        super.onCreate(state);
    }
}
