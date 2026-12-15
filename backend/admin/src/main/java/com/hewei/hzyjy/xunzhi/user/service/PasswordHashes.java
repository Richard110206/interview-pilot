package com.hewei.hzyjy.xunzhi.user.service;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.Base64;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;

public final class PasswordHashes {
    private PasswordHashes() {}
    private static final SecureRandom RANDOM=new SecureRandom();
    private static final String PREFIX="pbkdf2-sha256$";
    public static boolean encoded(String value) {return value!=null && value.startsWith(PREFIX);}
    public static String hash(String password) {
        byte[] salt=new byte[16];RANDOM.nextBytes(salt);
        return PREFIX+"600000$"+Base64.getEncoder().encodeToString(salt)+"$"+
                Base64.getEncoder().encodeToString(derive(password,salt,600000));
    }
    public static boolean matches(String password,String stored) {
        if(password==null || stored==null)return false;
        if(!encoded(stored))return MessageDigest.isEqual(password.getBytes(StandardCharsets.UTF_8),stored.getBytes(StandardCharsets.UTF_8));
        try {
            String[] p=stored.split("\\$");int rounds=Integer.parseInt(p[1]);
            if(p.length!=4 || rounds<100000 || rounds>2000000)return false;
            byte[] salt=Base64.getDecoder().decode(p[2]);byte[] expected=Base64.getDecoder().decode(p[3]);
            return salt.length==16 && expected.length==32 && MessageDigest.isEqual(expected,derive(password,salt,rounds));
        } catch(RuntimeException ex){return false;}
    }
    private static byte[] derive(String password,byte[] salt,int rounds) {
        PBEKeySpec spec=new PBEKeySpec(password.toCharArray(),salt,rounds,256);
        try{return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded();}
        catch(GeneralSecurityException ex){throw new IllegalStateException("密码哈希初始化失败",ex);}
        finally{spec.clearPassword();}
    }
}
