package com.hewei.hzyjy.xunzhi.interview.knowledge.service;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.hewei.hzyjy.xunzhi.common.convention.exception.ClientException;
import com.hewei.hzyjy.xunzhi.interview.knowledge.dao.entity.*;
import com.hewei.hzyjy.xunzhi.interview.knowledge.dao.mapper.*;
import java.util.List;
import java.util.Objects;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
@Service
@RequiredArgsConstructor
public class KnowledgeLibraries {
    private final KnowledgeLibraryMapper libraries;
    private final KnowledgeDocumentMapper documents;
    public record LibraryInput(String name,String description) {}
    public List<KnowledgeLibraryDO> list(Long owner) {
        return libraries.selectList(Wrappers.<KnowledgeLibraryDO>lambdaQuery().eq(KnowledgeLibraryDO::getDelFlag,0)
                .and(q->q.eq(KnowledgeLibraryDO::getOwnerId,owner).or().eq(KnowledgeLibraryDO::getId,1L)).orderByAsc(KnowledgeLibraryDO::getId));
    }
    public KnowledgeLibraryDO readable(Long id,Long owner) {
        var lib=libraries.selectById(id);
        if(lib==null || !Integer.valueOf(0).equals(lib.getDelFlag()) ||
                !(Objects.equals(lib.getOwnerId(),owner)&&owner!=null || lib.getId()==1L))
            throw new ClientException("知识库不存在或无权访问");
        return lib;
    }
    public KnowledgeLibraryDO writable(Long id,Long owner) {
        if(owner==null)throw new ClientException("请先登录");
        var lib=readable(id,owner);
        if(!Objects.equals(lib.getOwnerId(),owner))throw new ClientException("只能维护本人的知识库");
        return lib;
    }
    public Long defaultLibrary(Long owner) {
        if(owner==null)throw new ClientException("请先登录");
        libraries.ensureDefault(owner);
        return libraries.selectOne(Wrappers.<KnowledgeLibraryDO>lambdaQuery().eq(KnowledgeLibraryDO::getOwnerId,owner)
                .eq(KnowledgeLibraryDO::getActiveName,"我的知识库")).getId();
    }
    @Transactional
    public KnowledgeLibraryDO save(Long id,LibraryInput input,Long owner) {
        String name=input==null||input.name()==null?"":input.name().trim();
        if(name.isEmpty()||name.length()>100)throw new ClientException("知识库名称应为1至100字符");
        String description=input.description()==null?"":input.description().trim();
        if(description.length()>500)throw new ClientException("知识库说明最多500字符");
        if(id!=null)libraries.lock(id);
        KnowledgeLibraryDO lib=id==null?new KnowledgeLibraryDO():writable(id,owner);
        if(libraries.selectCount(Wrappers.<KnowledgeLibraryDO>lambdaQuery().eq(KnowledgeLibraryDO::getOwnerId,owner)
                .eq(KnowledgeLibraryDO::getActiveName,name).ne(id!=null,KnowledgeLibraryDO::getId,id))>0)
            throw new ClientException("已有同名知识库");
        lib.setOwnerId(owner);lib.setName(name);lib.setActiveName(name);lib.setDescription(description);lib.setDelFlag(0);
        if(id==null)libraries.insert(lib);else libraries.updateById(lib);
        return lib;
    }
    @Transactional
    public void delete(Long id,Long owner) {
        writable(id,owner);libraries.lock(id);
        if(documents.selectCount(Wrappers.<KnowledgeDocumentDO>lambdaQuery().eq(KnowledgeDocumentDO::getLibraryId,id).eq(KnowledgeDocumentDO::getDelFlag,0))>0)
            throw new ClientException("请先删除库内资料，再删除知识库");
        libraries.update(null,Wrappers.<KnowledgeLibraryDO>lambdaUpdate().eq(KnowledgeLibraryDO::getId,id)
                .set(KnowledgeLibraryDO::getDelFlag,1).set(KnowledgeLibraryDO::getActiveName,null));
    }
}
