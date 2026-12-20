// Offscreen only. Compare the VT read path separately from glyph layout and GPU upload.
#import <Foundation/Foundation.h>
#import <CoreText/CoreText.h>
#import <Metal/Metal.h>
#import <CoreImage/CoreImage.h>
#import <ghostty/vt.h>
#import <mach/mach_time.h>

static double ms(void) {
    struct mach_timebase_info info;
    mach_timebase_info(&info);
    return mach_absolute_time() * (double)info.numer / info.denom / 1e6;
}
int main(void) {
    @autoreleasepool {
        GhosttyTerminal term = NULL;
        GhosttyFormatter formatter = NULL;
        if (ghostty_terminal_new(NULL, &term, 120, 40) != GHOSTTY_SUCCESS ||
            ghostty_formatter_terminal_new(NULL, &formatter, term) != GHOSTTY_SUCCESS) return 1;
        NSData *input = [NSFileHandle.fileHandleWithStandardInput readDataToEndOfFile];
        double start = ms();
        ghostty_terminal_vt_write(term, input.bytes, input.length);
        double parsed = ms();
        uint8_t data[120*40*16];
        size_t used = 0;
        if (ghostty_formatter_format_buf(formatter, data, sizeof(data), &used) != GHOSTTY_SUCCESS) return 2;
        NSString *frame = [[NSString alloc] initWithBytes:data length:used encoding:NSUTF8StringEncoding];
        if (![frame containsString:@"READY 9999"] || ![frame containsString:@"会话"]) return 3;
        CGColorSpaceRef space = CGColorSpaceCreateDeviceRGB();
        CGContextRef context = CGBitmapContextCreate(NULL, 1200, 800, 8, 4800, space, kCGImageAlphaPremultipliedLast);
        CTFontRef font = CTFontCreateWithName(CFSTR("Menlo"), 14, NULL);
        NSDictionary *attrs = @{(__bridge id)kCTFontAttributeName: (__bridge id)font,
            (__bridge id)kCTForegroundColorFromContextAttributeName: @YES};
        id<MTLDevice> device = MTLCreateSystemDefaultDevice();
        CIContext *renderer = device ? [CIContext contextWithMTLDevice:device] : nil;
        id<MTLCommandQueue> queue = [device newCommandQueue];
        MTLTextureDescriptor *desc = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm width:1200 height:800 mipmapped:NO];
        desc.usage = MTLTextureUsageShaderRead | MTLTextureUsageShaderWrite | MTLTextureUsageRenderTarget;
        id<MTLTexture> tex = [device newTextureWithDescriptor:desc];
        double cpu = 0, gpu = 0;
        for (int n=0; n<61; n++) @autoreleasepool {
            double t = ms();
            CGContextSetRGBFillColor(context, .10,.10,.11,1);
            CGContextFillRect(context, CGRectMake(0,0,1200,800));
            CGContextSetRGBFillColor(context, .93,.93,.94,1);
            CGFloat y = 780;
            for (NSString *line in [frame componentsSeparatedByString:@"\n"]) {
                NSAttributedString *str = [[NSAttributedString alloc] initWithString:line attributes:attrs];
                CTLineRef row = CTLineCreateWithAttributedString((__bridge CFAttributedStringRef)str);
                CGContextSetTextPosition(context,10,y);
                CTLineDraw(row,context);
                CFRelease(row);
                y -= 19;
            }
            CGImageRef snapshot = CGBitmapContextCreateImage(context);
            double painted = ms();
            if (renderer && tex) {
                id<MTLCommandBuffer> command = queue.commandBuffer;
                [renderer render:[CIImage imageWithCGImage:snapshot] toMTLTexture:tex commandBuffer:command bounds:CGRectMake(0,0,1200,800) colorSpace:space];
                [command commit];
                [command waitUntilCompleted];
                if (command.status != MTLCommandBufferStatusCompleted) return 4;
            }
            if (n) { cpu += painted-t; gpu += ms()-painted; }
            CGImageRelease(snapshot);
        }
        printf("Ghostty VT %.2f ms for %zu bytes, CoreText %.2f ms/frame, Metal %s %.2f ms/frame\n",
               parsed-start, input.length, cpu/60, device ? device.name.UTF8String : "unavailable",gpu/60);
        CFRelease(font);
        CGContextRelease(context);
        CGColorSpaceRelease(space);
        ghostty_formatter_free(formatter);
        ghostty_terminal_free(term);
    }
    return 0;
}
