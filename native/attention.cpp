// Full FP32 local attention for the Harmonix checkpoints. Each output uses
// the original reduction order. Only independent output rows run in parallel.
#include <algorithm>
#include <dispatch/dispatch.h>
#include <cstdint>

using Index = int64_t;

static Index start(Index i, Index n, Index d) {
    // Clip the five-element window within the same dilation residue.
    return i - std::min<Index>(i/d, std::max<Index>(2, 4-(n-1-i)/d))*d;
}

template<bool spatial, bool scores>
static void compute(const float *a, const float *b, const float *bias,
                    float *out, Index planes, Index height, Index width, Index d) {
    constexpr int rows = spatial ? 5 : 1;
    constexpr int count = rows*5;
    const Index size = height*width;
    const Index total = planes*size;
    dispatch_apply(4, dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^(size_t part) {
        for (Index i=total*part/4; i<total*(part+1)/4; ++i) {
            const Index plane=i/size, y=i/width%height, x=i%width;
            const Index top=spatial ? start(y,height,d) : 0, left=start(x,width,d);
            const Index off=(plane%2)*(spatial ? 81 : 9)
                + (spatial ? (4+(top-y)/d)*9 : 0) + 4+(left-x)/d;
            float sum[12]={};
            for (int r=0; r<rows; ++r) {
                const float *v=b+12*(plane*size+(top+r*d)*width+left);
                for (int c=0; c<5; ++c) {
                    const float *value=v+c*d*12;
                    if constexpr(scores) {
                        // NATTEN reduces eight rounded products then four FMAs.
                        #pragma clang fp contract(off)
                        float dot=0;
                        for (int j=0; j<8; ++j) dot+=a[i*12+j]*value[j];
                        for (int j=8; j<12; ++j) dot=__builtin_fmaf(a[i*12+j],value[j],dot);
                        out[i*count+r*5+c]=dot+bias[off+r*9+c];
                    } else {
                        const float weight=a[i*count+r*5+c];
                        for (int j=0; j<12; ++j) sum[j]+=weight*value[j];
                    }
                }
            }
            if constexpr(!scores) std::copy_n(sum,12,out+i*12);
        }
    });
}

extern "C" void sway_attention(const float *a, const float *b, const float *bias,
                               float *out, Index planes, Index height, Index width, Index d) {
    auto fn = height==1 ? (bias ? compute<false,true> : compute<false,false>)
                        : (bias ? compute<true,true> : compute<true,false>);
    fn(a,b,bias,out,planes,height,width,d);
}
