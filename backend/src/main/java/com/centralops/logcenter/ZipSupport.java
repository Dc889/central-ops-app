package com.centralops.logcenter;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.zip.CRC32;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

public final class ZipSupport {
    private ZipSupport() {}

    public record NamedContent(String name, String content) {}

    public static byte[] makeZip(List<NamedContent> files) {
        try (ByteArrayOutputStream bos = new ByteArrayOutputStream();
                ZipOutputStream zos = new ZipOutputStream(bos)) {
            for (NamedContent file : files) {
                byte[] data = file.content().getBytes(StandardCharsets.UTF_8);
                ZipEntry entry = new ZipEntry(file.name());
                entry.setSize(data.length);
                CRC32 crc = new CRC32();
                crc.update(data);
                entry.setCrc(crc.getValue());
                entry.setMethod(ZipEntry.STORED);
                entry.setCompressedSize(data.length);
                zos.putNextEntry(entry);
                zos.write(data);
                zos.closeEntry();
            }
            zos.finish();
            return bos.toByteArray();
        } catch (IOException ex) {
            throw new IllegalStateException(ex);
        }
    }
}
