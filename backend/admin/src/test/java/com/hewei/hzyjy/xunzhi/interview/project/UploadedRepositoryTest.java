package com.hewei.hzyjy.xunzhi.interview.project;

import org.junit.jupiter.api.Test;
import com.hewei.hzyjy.xunzhi.common.convention.exception.ClientException;
import java.io.*;
import java.util.zip.*;
import static org.junit.jupiter.api.Assertions.*;

class UploadedRepositoryTest {
    private byte[] zip(String path,String value)throws Exception {
        var out=new ByteArrayOutputStream();try(var zip=new ZipOutputStream(out)){zip.putNextEntry(new ZipEntry(path));zip.write(value.getBytes(java.nio.charset.StandardCharsets.UTF_8));zip.closeEntry();}return out.toByteArray();
    }
    @Test void supportsRootFilesAndCommonProjectFolder()throws Exception {
        var client=new GitHubRepositoryClient();
        assertEquals("Service.java",client.uploadedSnapshot(zip("Service.java","class Service {}"),"project.zip").files().get(0).path());
        assertEquals("src/Service.java",client.uploadedSnapshot(zip("project/src/Service.java","class Service {}"),"project.zip").files().get(0).path());
    }
    @Test void rejectsTraversalAndBinaryOnlyArchives() {
        var client=new GitHubRepositoryClient();
        assertThrows(ClientException.class,()->client.uploadedSnapshot(zip("project/../Service.java","class Service {}"),"project.zip"));
        assertThrows(ClientException.class,()->client.uploadedSnapshot(zip("project/bin/app.class","binary"),"project.zip"));
    }
    @Test void removesCredentialAssignmentsBeforeIndexing()throws Exception {
        var snapshot=new GitHubRepositoryClient().uploadedSnapshot(zip("Service.java","class Service {}\napi_key=private-value"),"project.zip");
        assertFalse(snapshot.files().get(0).content().contains("private-value"));assertEquals(64,snapshot.commitSha().length());
    }
}
