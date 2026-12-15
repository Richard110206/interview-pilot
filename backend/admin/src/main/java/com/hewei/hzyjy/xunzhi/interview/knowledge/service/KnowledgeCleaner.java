package com.hewei.hzyjy.xunzhi.interview.knowledge.service;
import cn.hutool.crypto.digest.DigestUtil;
import com.hewei.hzyjy.xunzhi.interview.knowledge.rag.PdfKnowledgeSplitter.Chunk;
import java.text.Normalizer;
import java.util.*;
import org.springframework.stereotype.Component;

@Component
public class KnowledgeCleaner {
    public record Cleaned(List<Chunk> chunks,String hash,int removed,String summary) {}
    public String text(String value) {
        return Normalizer.normalize(value==null?"":value,Normalizer.Form.NFC)
                .replace("\uFEFF","").replace("\u200B","").replace("\u00A0"," ")
                .replace("\r\n","\n").replace('\r','\n')
                .replaceAll("[\\p{Cc}&&[^\\n\\t]]","")
                .replaceAll("[ \\t]+"," ").replaceAll(" *\\n *","\n")
                .replaceAll("\\n{3,}","\n\n").trim();
    }
    public Cleaned clean(List<Chunk> input) {
        Set<String> seen=new HashSet<>();List<Chunk> output=new ArrayList<>();
        for(Chunk c:input) {
            String content=text(c.content());
            if(content.isBlank())continue;
            String key=content.replaceAll("\\s+","");
            if(seen.add(key))output.add(new Chunk(text(c.heading()),content,c.pageStart(),c.pageEnd()));
        }
        String canonical=output.stream().map(c->c.content().replaceAll("\\s+","")).collect(java.util.stream.Collectors.joining("\n"));
        int removed=input.size()-output.size();
        return new Cleaned(List.copyOf(output),DigestUtil.sha256Hex(canonical),removed,
                "空白与控制字符规范化；原始"+input.size()+"块，保留"+output.size()+"块，移除空/重复块"+removed+"个");
    }
}
