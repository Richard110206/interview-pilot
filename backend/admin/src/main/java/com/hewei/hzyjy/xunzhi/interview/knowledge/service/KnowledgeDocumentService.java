package com.hewei.hzyjy.xunzhi.interview.knowledge.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.hewei.hzyjy.xunzhi.common.convention.context.UserContext;
import com.hewei.hzyjy.xunzhi.common.convention.exception.ClientException;
import com.hewei.hzyjy.xunzhi.interview.knowledge.dao.entity.*;
import com.hewei.hzyjy.xunzhi.interview.knowledge.dao.mapper.*;
import com.hewei.hzyjy.xunzhi.interview.knowledge.rag.*;
import com.hewei.hzyjy.xunzhi.user.service.UserRoleService;
import java.nio.ByteBuffer;
import java.nio.charset.*;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.multipart.MultipartFile;

@Service
@RequiredArgsConstructor
public class KnowledgeDocumentService {
    private final KnowledgeDocumentMapper documentMapper;
    private final KnowledgeChunkMapper chunkMapper;
    private final KnowledgeLibraryMapper libraryMapper;
    private final KnowledgeReviewEventMapper events;
    private final KnowledgeLibraries libraries;
    private final KnowledgeRagProperties properties;
    private final PdfKnowledgeSplitter splitter;
    private final KnowledgeCleaner cleaner;
    private final KnowledgeRagService rag;
    private final UserRoleService roles;
    private final TransactionTemplate transactions;

    public record UploadResult(Long documentId,int pages,int chunks,boolean vectorIndexed,boolean duplicate,String cleaningSummary,Long libraryId) {}
    private record Saved(KnowledgeDocumentDO document,List<KnowledgeChunkDO> chunks,boolean duplicate) {}
    public record ContentPage(List<KnowledgeChunkDO> items,long total,int page,int size) {}
    public record ReviewRequest(boolean approve,String note,Integer version) {}
    public record MetadataInput(String title,String category,String sourceNote) {}
    public KnowledgeDocumentDO updateMetadata(Long id,MetadataInput input,UserContext user) {
        return transactions.execute(tx->{
            var doc=documentMapper.lock(id);live(id);owner(doc,user);
            if("PENDING".equals(doc.getReviewStatus()))throw new ClientException("请先撤回投稿，再修改资料说明");
            String title=bounded(input.title(),256,"标题");if(title.isBlank())throw new ClientException("标题不能为空");
            doc.setTitle(title);doc.setCategory(bounded(input.category(),64,"分类"));doc.setSourceNote(bounded(input.sourceNote(),256,"来源说明"));
            doc.setVersion(doc.getVersion()+1);documentMapper.updateById(doc);return doc;
        });
    }

    public UploadResult upload(MultipartFile file,String title,String category,String password,String sourceNote,Long libraryId,UserContext user) {
        if(file==null || file.isEmpty())throw new ClientException("请选择非空 PDF、TXT 或 Markdown 文件");
        if(file.getSize()>properties.getMaxFileSizeMb()*1024L*1024L)throw new ClientException("文件超过大小限制");
        String filename=file.getOriginalFilename()==null?"knowledge.pdf":file.getOriginalFilename();
        filename=filename.replace('\\','/');filename=filename.substring(filename.lastIndexOf('/')+1);
        final String safeFilename=bounded(filename,256,"文件名");
        String extension=filename.toLowerCase(Locale.ROOT);
        PdfKnowledgeSplitter.SplitResult split;
        try {
            if(extension.endsWith(".pdf"))split=splitter.split(file.getBytes(),password,properties.getMaxPages(),properties.getChunkSize(),properties.getChunkOverlap());
            else if(extension.endsWith(".txt")||extension.endsWith(".md")) {
                if(file.getSize()>2*1024*1024)throw new ClientException("文本文件最多2MB");
                String text=StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(file.getBytes())).toString();
                split=splitter.splitText(cleaner.text(text),properties.getChunkSize(),properties.getChunkOverlap());
            } else throw new ClientException("支持 PDF、UTF-8 TXT 和 Markdown 文件");
        } catch(ClientException ex){throw ex;}
        catch(Exception ex){throw new ClientException(extension.endsWith(".pdf")?"PDF 解析失败，请检查文件或密码":"文本读取失败，请使用 UTF-8 编码");}
        var cleaned=cleaner.clean(split.chunks());
        if(cleaned.chunks().isEmpty())throw new ClientException("未提取到足够的有效文字，扫描 PDF 请先转为文本");
        if(cleaned.chunks().size()>4000 || cleaned.chunks().stream().mapToInt(c->c.content().length()).sum()>2_000_000)
            throw new ClientException("提取文本超过200万字符或4000块，请拆分后上传");
        Long target=libraryId==null?libraries.defaultLibrary(user.getUserId()):libraryId;
        String finalTitle=bounded(title==null||title.isBlank()?safeFilename:title.trim(),256,"标题");
        String finalCategory=bounded(category,64,"分类");String finalSource=bounded(sourceNote,256,"来源说明");
        Saved saved=transactions.execute(status->{
            libraryMapper.lock(target);libraries.writable(target,user.getUserId());
            String scope="LIB:"+target;
            var existing=documentMapper.selectOne(Wrappers.<KnowledgeDocumentDO>lambdaQuery()
                    .eq(KnowledgeDocumentDO::getDedupScope,scope).eq(KnowledgeDocumentDO::getActiveHash,cleaned.hash()).eq(KnowledgeDocumentDO::getDelFlag,0));
            if(existing!=null)return new Saved(existing,List.of(),true);
            KnowledgeDocumentDO doc=new KnowledgeDocumentDO();
            doc.setOwnerId(user.getUserId());doc.setLibraryId(target);doc.setVisibility("PRIVATE");doc.setReviewStatus("NONE");
            doc.setReviewNote("");doc.setVersion(0);doc.setTitle(finalTitle);doc.setFileName(safeFilename);doc.setCategory(finalCategory);
            doc.setPageCount(split.pages());doc.setChunkCount(cleaned.chunks().size());doc.setStatus(1);doc.setDelFlag(0);
            doc.setSourceNote(finalSource);doc.setContentHash(cleaned.hash());doc.setActiveHash(cleaned.hash());doc.setDedupScope(scope);
            doc.setCleaningSummary(cleaned.summary());doc.setIndexStatus("PENDING");documentMapper.insert(doc);
            List<KnowledgeChunkDO> chunks=new ArrayList<>();
            for(var c:cleaned.chunks()) {
                var entity=new KnowledgeChunkDO();entity.setDocumentId(doc.getId());entity.setChunkSeq(chunks.size()+1);
                entity.setHeading(c.heading().substring(0,Math.min(c.heading().length(),500)));entity.setContent(c.content());
                entity.setPageStart(c.pageStart());entity.setPageEnd(c.pageEnd());entity.setDelFlag(0);chunkMapper.insert(entity);chunks.add(entity);
            }
            return new Saved(doc,chunks,false);
        });
        boolean indexed=saved.duplicate()?"READY".equals(saved.document().getIndexStatus()):index(saved);
        var d=saved.document();return new UploadResult(d.getId(),d.getPageCount(),d.getChunkCount(),indexed,saved.duplicate(),d.getCleaningSummary(),d.getLibraryId());
    }

    public List<KnowledgeDocumentDO> list(Long libraryId,UserContext user) {
        if(libraryId!=null)libraries.readable(libraryId,user.getUserId());
        return documentMapper.selectList(Wrappers.<KnowledgeDocumentDO>lambdaQuery().eq(KnowledgeDocumentDO::getDelFlag,0)
                .eq(libraryId!=null,KnowledgeDocumentDO::getLibraryId,libraryId)
                .and(q->q.eq(KnowledgeDocumentDO::getVisibility,"PUBLIC").or().eq(KnowledgeDocumentDO::getOwnerId,user.getUserId()))
                .orderByDesc(KnowledgeDocumentDO::getUpdateTime));
    }
    public KnowledgeDocumentDO readable(Long id,UserContext user) {
        var d=live(id);
        if("PUBLIC".equals(d.getVisibility()) || Objects.equals(d.getOwnerId(),user.getUserId()) ||
                "PENDING".equals(d.getReviewStatus()) && roles.roles(user.getUsername()).reviewer())return d;
        throw new ClientException("文档不存在或无权访问");
    }
    private KnowledgeDocumentDO live(Long id) {
        var d=documentMapper.selectById(id);
        if(d==null || !Integer.valueOf(0).equals(d.getDelFlag()))throw new ClientException("文档不存在或已删除");
        return d;
    }
    private void owner(KnowledgeDocumentDO d,UserContext u) {
        if(!"PRIVATE".equals(d.getVisibility()) || !Objects.equals(d.getOwnerId(),u.getUserId()))throw new ClientException("只能操作本人的私有资料");
    }
    public void delete(Long id,UserContext user) {
        var initial=live(id);
        transactions.executeWithoutResult(tx->{
            libraryMapper.lock(initial.getLibraryId());var doc=documentMapper.lock(id);live(id);
            if("PUBLIC".equals(doc.getVisibility()))roles.requireAdmin(user);else owner(doc,user);
            if("PENDING".equals(doc.getReviewStatus()))throw new ClientException("请先撤回投稿，再删除资料");
            documentMapper.update(null,Wrappers.<KnowledgeDocumentDO>lambdaUpdate().eq(KnowledgeDocumentDO::getId,id)
                    .set(KnowledgeDocumentDO::getDelFlag,1).set(KnowledgeDocumentDO::getActiveHash,null));
            chunkMapper.update(null,Wrappers.<KnowledgeChunkDO>lambdaUpdate().eq(KnowledgeChunkDO::getDocumentId,id).set(KnowledgeChunkDO::getDelFlag,1));
            if("PUBLIC".equals(doc.getVisibility())) {
                documentMapper.update(null,Wrappers.<KnowledgeDocumentDO>lambdaUpdate().eq(KnowledgeDocumentDO::getPublicDocumentId,id)
                        .eq(KnowledgeDocumentDO::getReviewStatus,"APPROVED").set(KnowledgeDocumentDO::getReviewStatus,"WITHDRAWN")
                        .set(KnowledgeDocumentDO::getReviewNote,"公共副本已由管理员下架"));
                event(id,user,"REMOVE_PUBLIC","公共资料下架",null);
            }
        });
        rag.removeDocument(id);
    }

    public KnowledgeDocumentDO submit(Long id,boolean consent,UserContext user) {
        if(!consent)throw new ClientException("投稿前请确认资料分享授权及隐私检查");
        return transactions.execute(tx->{
            var d=documentMapper.lock(id);live(id);owner(d,user);
            if("PENDING".equals(d.getReviewStatus()))throw new ClientException("资料已在待审队列中");
            if("APPROVED".equals(d.getReviewStatus()))throw new ClientException("资料已有公共副本");
            if(d.getSourceNote()==null || d.getSourceNote().isBlank())throw new ClientException("请补充来源与分享授权说明后投稿");
            d.setReviewStatus("PENDING");d.setReviewNote("");d.setSubmittedAt(new Date());d.setVersion(d.getVersion()+1);
            documentMapper.updateById(d);event(id,user,"SUBMIT","确认有权分享并已检查隐私",null);return d;
        });
    }
    public void cancel(Long id,UserContext user) {
        transactions.executeWithoutResult(tx->{
            var d=documentMapper.lock(id);live(id);owner(d,user);
            if(!"PENDING".equals(d.getReviewStatus()))throw new ClientException("当前资料不在待审状态");
            d.setReviewStatus("NONE");d.setReviewNote("投稿已撤回");d.setVersion(d.getVersion()+1);documentMapper.updateById(d);
            event(id,user,"CANCEL","投稿人撤回",null);
        });
    }
    public List<KnowledgeDocumentDO> pending(UserContext user) {
        roles.requireReviewer(user);
        return documentMapper.selectList(Wrappers.<KnowledgeDocumentDO>lambdaQuery().eq(KnowledgeDocumentDO::getDelFlag,0)
                .eq(KnowledgeDocumentDO::getReviewStatus,"PENDING").orderByAsc(KnowledgeDocumentDO::getSubmittedAt));
    }
    public KnowledgeDocumentDO review(Long id,ReviewRequest request,UserContext user) {
        roles.requireReviewer(user);
        String note=bounded(request.note(),500,"审核意见");
        if(!request.approve() && note.isBlank())throw new ClientException("驳回时请填写具体原因");
        Saved result=transactions.execute(tx->{
            libraryMapper.lock(1L);var d=documentMapper.lock(id);live(id);
            if(Objects.equals(d.getOwnerId(),user.getUserId()))throw new ClientException("不能审核自己的投稿");
            if(!"PENDING".equals(d.getReviewStatus()) || !Objects.equals(d.getVersion(),request.version()))throw new ClientException("投稿状态已改变，请刷新队列");
            if(!request.approve()) {
                d.setReviewStatus("REJECTED");d.setReviewNote(note);d.setReviewedBy(user.getUserId());d.setReviewedAt(new Date());
                d.setVersion(d.getVersion()+1);documentMapper.updateById(d);event(id,user,"REJECT",note,null);return new Saved(d,List.of(),true);
            }
            backfillPublicHashes();
            var source=chunks(id);
            var cleaned=cleaner.clean(source.stream().map(c->new PdfKnowledgeSplitter.Chunk(c.getHeading(),c.getContent(),c.getPageStart(),c.getPageEnd())).toList());
            if(cleaned.chunks().isEmpty())throw new ClientException("资料无有效内容，不能发布");
            if(documentMapper.selectCount(Wrappers.<KnowledgeDocumentDO>lambdaQuery().eq(KnowledgeDocumentDO::getVisibility,"PUBLIC")
                    .eq(KnowledgeDocumentDO::getContentHash,cleaned.hash()).eq(KnowledgeDocumentDO::getDelFlag,0))>0)
                throw new ClientException("系统知识库已有相同内容，请核对后驳回重复投稿");
            var publication=new KnowledgeDocumentDO();publication.setLibraryId(1L);publication.setVisibility("PUBLIC");publication.setReviewStatus("NONE");
            publication.setTitle(d.getTitle());publication.setFileName(d.getFileName());publication.setCategory(d.getCategory());publication.setSourceNote(d.getSourceNote());
            publication.setPageCount(d.getPageCount());publication.setChunkCount(cleaned.chunks().size());publication.setDelFlag(0);publication.setStatus(1);
            publication.setSourceDocumentId(id);publication.setContentHash(cleaned.hash());publication.setActiveHash(cleaned.hash());publication.setDedupScope("PUBLIC");
            publication.setCleaningSummary(cleaned.summary());publication.setIndexStatus("PENDING");publication.setVersion(0);documentMapper.insert(publication);
            List<KnowledgeChunkDO> published=new ArrayList<>();
            for(var c:cleaned.chunks()) {
                var entity=new KnowledgeChunkDO();entity.setDocumentId(publication.getId());entity.setChunkSeq(published.size()+1);entity.setHeading(c.heading());
                entity.setContent(c.content());entity.setPageStart(c.pageStart());entity.setPageEnd(c.pageEnd());entity.setDelFlag(0);chunkMapper.insert(entity);published.add(entity);
            }
            d.setReviewStatus("APPROVED");d.setReviewNote(note);d.setReviewedBy(user.getUserId());d.setReviewedAt(new Date());
            d.setPublicDocumentId(publication.getId());d.setVersion(d.getVersion()+1);documentMapper.updateById(d);
            event(id,user,"APPROVE",note,publication.getId());return new Saved(publication,published,false);
        });
        if(!result.duplicate())index(result);
        return documentMapper.selectById(result.document().getId());
    }
    private void backfillPublicHashes() {
        var old=documentMapper.selectList(Wrappers.<KnowledgeDocumentDO>lambdaQuery().eq(KnowledgeDocumentDO::getVisibility,"PUBLIC")
                .eq(KnowledgeDocumentDO::getDelFlag,0).isNull(KnowledgeDocumentDO::getContentHash));
        for(var d:old) {
            var clean=cleaner.clean(chunks(d.getId()).stream().map(c->new PdfKnowledgeSplitter.Chunk(c.getHeading(),c.getContent(),c.getPageStart(),c.getPageEnd())).toList());
            d.setContentHash(clean.hash());documentMapper.updateById(d);
        }
    }
    public ContentPage content(Long id,int page,int size,UserContext user) {
        readable(id,user);int safePage=Math.max(1,Math.min(page,10000)),safeSize=Math.max(1,Math.min(size,50));
        var result=chunkMapper.selectPage(new com.baomidou.mybatisplus.extension.plugins.pagination.Page<KnowledgeChunkDO>(safePage,safeSize),
                Wrappers.<KnowledgeChunkDO>lambdaQuery().eq(KnowledgeChunkDO::getDocumentId,id).eq(KnowledgeChunkDO::getDelFlag,0).orderByAsc(KnowledgeChunkDO::getChunkSeq));
        return new ContentPage(result.getRecords(),result.getTotal(),safePage,safeSize);
    }
    public List<KnowledgeReviewEventDO> history(Long id,UserContext user) {
        readable(id,user);return events.selectList(Wrappers.<KnowledgeReviewEventDO>lambdaQuery().eq(KnowledgeReviewEventDO::getDocumentId,id).orderByDesc(KnowledgeReviewEventDO::getId));
    }
    public List<KnowledgeRagService.KnowledgeHit> search(String query,Integer topK,Long library,UserContext user) {
        if(query==null||query.isBlank()||query.length()>1000)throw new ClientException("检索词应为1至1000字符");
        if(library!=null)libraries.readable(library,user.getUserId());
        return rag.searchForUser(query,topK==null?0:topK,user.getUserId(),library);
    }
    public int rebuild(Long library,UserContext user) {
        if(library==null)roles.requireAdmin(user);
        else if(library==1L)roles.requireAdmin(user);else libraries.writable(library,user.getUserId());
        var docs=library==null?documentMapper.selectList(Wrappers.<KnowledgeDocumentDO>lambdaQuery().eq(KnowledgeDocumentDO::getDelFlag,0)):
                documentMapper.selectList(Wrappers.<KnowledgeDocumentDO>lambdaQuery().eq(KnowledgeDocumentDO::getLibraryId,library).eq(KnowledgeDocumentDO::getDelFlag,0));
        int count=0;
        for(var d:docs) {if(index(new Saved(d,chunks(d.getId()),false)))count+=d.getChunkCount();}
        return count;
    }
    private List<KnowledgeChunkDO> chunks(Long id) {
        return chunkMapper.selectList(Wrappers.<KnowledgeChunkDO>lambdaQuery().eq(KnowledgeChunkDO::getDocumentId,id)
                .eq(KnowledgeChunkDO::getDelFlag,0).orderByAsc(KnowledgeChunkDO::getChunkSeq));
    }
    private boolean index(Saved saved) {
        boolean ready=rag.indexDocument(saved.document(),saved.chunks());
        var update=new KnowledgeDocumentDO();update.setId(saved.document().getId());update.setIndexStatus(ready?"READY":"FAILED");documentMapper.updateById(update);
        return ready;
    }
    private void event(Long id,UserContext user,String action,String note,Long published) {
        var event=new KnowledgeReviewEventDO();event.setDocumentId(id);event.setActorId(user.getUserId());event.setAction(action);
        event.setNote(note);event.setPublicDocumentId(published);events.insert(event);
    }
    private String bounded(String value,int max,String field) {
        String text=value==null?"":value.trim();if(text.length()>max)throw new ClientException(field+"最多"+max+"字符");return text;
    }
}
