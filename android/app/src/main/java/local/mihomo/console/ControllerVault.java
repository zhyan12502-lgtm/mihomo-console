package local.mihomo.console;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

@CapacitorPlugin(name = "ControllerVault")
public class ControllerVault extends Plugin {
    private static final String ALIAS = "local.mihomo.console.controller";
    private static final String ALGORITHM = "AES/GCM/NoPadding";

    private SharedPreferences storage() {
        return getContext().getSharedPreferences("controller_vault", Context.MODE_PRIVATE);
    }

    private SecretKey key(boolean create) throws Exception {
        KeyStore keys = KeyStore.getInstance("AndroidKeyStore");
        keys.load(null);
        if (!create || keys.containsAlias(ALIAS)) return (SecretKey) keys.getKey(ALIAS, null);
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS,
            KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return generator.generateKey();
    }

    @PluginMethod
    public void read(PluginCall call) {
        JSObject result = new JSObject();
        String record = storage().getString("record", null);
        if (record != null) {
            try {
                String[] fields = record.split(":", 2);
                Cipher cipher = Cipher.getInstance(ALGORITHM);
                cipher.init(Cipher.DECRYPT_MODE, key(false),
                    new GCMParameterSpec(128, Base64.decode(fields[0], Base64.NO_WRAP)));
                result.put("value", new String(cipher.doFinal(
                    Base64.decode(fields[1], Base64.NO_WRAP)), StandardCharsets.UTF_8));
            } catch (Exception unavailable) {
                // Missing or invalid device key: require re-entry, keep other settings usable.
            }
        }
        call.resolve(result);
    }

    @PluginMethod
    public void write(PluginCall call) {
        String value = call.getString("value", "");
        SharedPreferences.Editor editor = storage().edit();
        try {
            if (value.isEmpty()) {
                editor.remove("record");
            } else {
                Cipher cipher = Cipher.getInstance(ALGORITHM);
                cipher.init(Cipher.ENCRYPT_MODE, key(true));
                byte[] encrypted = cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
                String iv = Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP);
                editor.putString("record", iv + ":" + Base64.encodeToString(encrypted, Base64.NO_WRAP));
            }
            if (editor.commit()) call.resolve(); else call.reject("Device storage unavailable");
        } catch (Exception failure) {
            call.reject("Device credential storage unavailable");
        }
    }
}
